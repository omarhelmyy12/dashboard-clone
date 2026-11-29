import express from "express";
import cors from "cors";
import session from "express-session";
import helmet from "helmet";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import FileStoreFactory from "session-file-store";
import axios from "axios";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import crypto from "crypto";
import zlib from "zlib";
import { AsyncLocalStorage } from "node:async_hooks";
import nodemailer from "nodemailer";
import { ConfidentialClientApplication } from "@azure/msal-node";
import { scheduledOdooTargetDecision, scheduledOdooTargetPolicy, gatedOdooDatabase, scheduledOdooTargetVerdictLine } from "./scheduled-odoo-target.mjs";
import { automaticMonthlyEngagementsRawDecision } from "./automatic-monthly-engagements.mjs";
import { createRouteAuthorityRegistry } from "./route-authority-policy.mjs";
import { installAndMeasureRouteAuthority } from "./route-authority-registration.mjs";
import { accountCanFromRoles, hasGrantedCapabilityFromRoles, accountHasNamedCapabilityFromRoles } from "./account-capabilities.mjs";
import { ROLE_SPLIT_MIGRATION_ID, planRoleSplit, applyRoleSplitInMemory, verifyRoleSplit, companyKeyForAccount } from "./role-split.mjs";
// Ticket 1866. The Project Manager a closing goes to is the CRM's own read, crmPmForClosing (server/crm-core.mjs).
import { closingPeriodOfMilestone } from "./closings.mjs";
import { setAccountPassword, verifyPassword } from "./account-password.mjs";
import { passwordRuleError } from "../shared/password-rule.mjs";
import { crmPmForClosing } from "./crm-core.mjs";
import {
  APPLY_CONFIRMATION, AccountReconciliationError, applyAccountReconciliation,
  createAccountReconciliationPreview, desiredRosterAccounts, parseRosterWorkbookBytes,
} from "./company-account-reconciliation.mjs";
import { auditOwnEvents } from "./audit-log-ownership.mjs";
import {
  CAPABILITIES, CAPABILITY_KEYS, PAGE_CAPABILITY, ROLE_TEMPLATES, ROLE_TEMPLATE_BY_KEY,
  LEGACY_ROLE_TEMPLATE, TEMPLATE_LEGACY_ROLE, accountRoleTemplateKey, resolveCapabilities, sanitizeCapabilityOverrides,
  isExactAdministrator, securityRankForAccount, sameCompany, accountCompanyId, validateCapabilityArray, CEO_WITHHELD_KEYS, positionForTitle, POSITION_BY_KEY,
} from "../shared/company-role-model.mjs";
import {
  CRM_CAPABILITY_KEYS, classifyClientMatch, configuredCompanyPair, decideCrmSequence, normalizeClientName,
  odooSearchToken, resolveCrmCompany, validateClientName, validateCrmRecords, validateSearchQuery,
  crmOdooMethodAllowed, CRM_KEY_MAX, normalizeClientNameAsTyped,
  CRM_FAMILY_KEYS, CRM_LOST_REASON_KEYS, CRM_SERVICES_MAX, CRM_SOURCE_KEYS, CRM_STALL_DAYS, daysInStage,
  decideStageMove, isCalendarDate, isTemplateId, newTemplateId, parseExchangeRate, templateIdProblems,
  validateCrmSettings, validateNote, validateSale, validateTerm,
  CRM_HANDLER_KEYS, CRM_SIGNED_STATES, engagementForOpportunity, crmClientStatus, crmEngagementRunning, crmToday,
  CRM_LIVE_STATES, crmOdooScopeDecision, crmOdooScopeRecord, crmHandoverDelivered,
  validateCrmRenewalSettings, renewalSettingsValues, decideRenewalSettingsPut, CRM_RENEWAL_SETTINGS_DEFAULTS,
  CRM_RENEWAL_SETTINGS_BOUNDS,
} from "./crm-core.mjs";
import { CRM_CLIENT_STATUS, CRM_ERRORS, CRM_LABELS, CRM_NOTIFICATIONS } from "../shared/crm-vocabulary.mjs";
import { annualValue, pipelineTotals } from "../shared/crm-money.mjs";
import { createCrmEngagementHandlers } from "./crm-engagements.mjs";
import { createCrmHandoverHandlers, crmRecordDeliveryCheck } from "./crm-handover.mjs";
// Round 8: a CRM delivery row's Odoo project, read before /materialize feeds the row.
import { crmDeliveryProjectState, crmDeliveryCheckRecord } from "./crm-core.mjs";
import { createCrmHandoverRunner } from "./crm-handover-run.mjs";
import { createCrmReportHandlers } from "./crm-reports.mjs";

// UID 1717 — capture both configuration ingress sources before dotenv can normalize whitespace or
// collapse duplicate declarations. The resulting decision is immutable for this process lifetime.
const dotenvPath = path.resolve(String(process.env.DOTENV_CONFIG_PATH || ".env"));
let rawDotenvSource = null; let rawDotenvReadError = false;
try { if (fs.existsSync(dotenvPath)) rawDotenvSource = fs.readFileSync(dotenvPath, "utf8"); }
catch { rawDotenvReadError = true; }
const automaticMonthlyEngagements = Object.freeze(automaticMonthlyEngagementsRawDecision({
  processEnvironment: process.env,
  dotenvSource: rawDotenvSource,
  dotenvReadError: rawDotenvReadError,
}));
console.log(`[monthly-engagements] configuration: ${automaticMonthlyEngagements.code}; state=${automaticMonthlyEngagements.enabled ? "enabled" : "disabled"}; source=${automaticMonthlyEngagements.source || "none"}.`);
dotenv.config({ path: dotenvPath, quiet: true });
// New CRM rollout (operator decision 7), read once after .env is loaded: anything but EXACTLY "all" means the
// exact Administrator only. No trimming and no case folding (audit 02c55d6 C1.1a; contract §12.1.4): " all" once
// opened the CRM to everyone. The rest of the CRM lives in the block before the route-authority census.
const CRM_ROLLOUT = process.env.CRM_ROLLOUT === "all" ? "all" : "admin";
if (CRM_ROLLOUT !== "all" && String(process.env.CRM_ROLLOUT ?? "").trim().toLowerCase() === "all") {
  console.warn(`[crm] CRM_ROLLOUT ${JSON.stringify(process.env.CRM_ROLLOUT)} is not exactly "all": rollout=admin`);
}
// New CRM round 4b (plan §2.3): the handover's Odoo writes, off unless the value is EXACTLY "on" (Q67). Read once,
// after .env, never trimmed or case-folded, and changed by no route, setting or page: the write gate allowlists the
// production database, so this switch is the only barrier between a handover and production Odoo.
const CRM_HANDOVER_ODOO_WRITES = process.env.CRM_HANDOVER_ODOO_WRITES === "on";
if (!CRM_HANDOVER_ODOO_WRITES && String(process.env.CRM_HANDOVER_ODOO_WRITES ?? "").trim().toLowerCase() === "on") {
  console.warn(`[crm] CRM_HANDOVER_ODOO_WRITES ${JSON.stringify(process.env.CRM_HANDOVER_ODOO_WRITES)} is not exactly "on": handover Odoo writes=off`);
}
// One id per process: a stored in_progress handover whose last attempt names another boot was interrupted.
const CRM_BOOT_ID = crypto.randomUUID();
// The CRM write scope (plan §2.4). While a handover or a CRM delivery-row run holds a scope open, every Odoo call
// made inside it, including the shared project creator's direct calls, is checked against that scope first.
const crmOdooScope = new AsyncLocalStorage();

// ══ R-12 — THE CREDENTIAL BACKSTOP (UID 1299 / 1302) ═════════════════════════════════════════════
//
// Credential safety here held BY CONVENTION: every Odoo-touching route wrapped its work and reduced
// errors to `.message`, across ~39 call sites, with no structural backstop. The property was real and
// measured — the credential reached no response body and no log — but nothing would have caught the
// fortieth route, and one call site already broke the convention by logging an error OBJECT.
//
// Axios is what makes this specific: it attaches the serialised request body to every error it throws
// (`err.config.data`), and the authenticate call carries the credential in that body. So an error object
// that reaches any serialiser carries the secret with it.
//
// The mechanism below is PORTED from `tools/live/odoo-ilike-cert.mjs` (docs/ until 2026-09-22), which was given these backstops and
// where the server was not. Placed immediately after the imports so it is installed before any other
// statement in this file can write.
//
// WHAT THIS IS NOT: it is not a claim that a credential can no longer be printed. It is a last line of
// defence under the convention, not a replacement for it.

// Every secret this process holds. Read once at startup; a value added to .env later is not covered
// until restart, which is stated rather than implied.
const SECRET_ENV_KEYS = ["ODOO_PASSWORD", "ODOO_API_KEY", "SESSION_SECRET", "AZURE_CLIENT_SECRET",
  "ADMIN_PASSWORD", "SMTP_PASS", "SMTP_PASSWORD"];

// ENCODINGS, because a substring filter over a value the program re-encodes will miss it. `Koz"man`
// serialises as `Koz\"man`, and on the probe three layers of substring filter missed together for
// exactly that reason.
//
// R-13: THIS LIST IS NOT THE CONTROL. It is enumerated and therefore incomplete on its own — the audit
// got `base64url`, `hex`, double-JSON and base64-of-the-JSON-form past it, `base64url` being two
// characters different from an entry that was caught. What these concrete strings are FOR is the cheap
// first pass and the streaming hold-back below, both of which need literal values to compare against.
// The general control is `containsSecret`, which DECODES rather than enumerates.
function secretForms(raw) {
  const forms = new Set([raw]);
  try { forms.add(JSON.stringify(raw).slice(1, -1)); } catch { /* not representable */ }
  try { forms.add(encodeURIComponent(raw)); } catch { /* not representable */ }
  try { forms.add(Buffer.from(raw, "utf8").toString("base64")); } catch { /* not representable */ }
  try { forms.add(Buffer.from(raw, "utf8").toString("base64url")); } catch { /* not representable */ }
  try { forms.add(Buffer.from(raw, "utf8").toString("hex")); } catch { /* not representable */ }
  forms.add(raw.replace(/\\/g, "\\\\"));
  return [...forms];
}
const SECRET_RAW = SECRET_ENV_KEYS
  .map((k) => String(process.env[k] || ""))
  .filter((v) => v.length >= 8);         // a short or empty value would match everything or nothing
const SECRET_FORMS = SECRET_RAW.flatMap(secretForms).filter((f) => f && f.length >= 8);

const scrubSecrets = (s) => {
  let out = String(s ?? "");
  for (const f of SECRET_FORMS) out = out.split(f).join("[REDACTED]");
  return out;
};

// WHAT THIS DOES: strips control characters and bounds the length. That is all, and R-13 exists partly
// because the comment here used to call it "the primary control — an ALLOWLIST" and claim a blob was
// "mangled whether or not its exact form was enumerated".
//
// BOTH HALVES WERE FALSE. The filter is `[^\x20-\x7E]`, which removes NON-PRINTABLE characters, and
// every encoding of a text secret is printable ASCII — so nothing was mangled. Measured against a
// secret the process had never seen, all nine encodings passed through intact, the raw value included.
//
// It is also not fixable by narrowing the character class, which is the tempting repair. The R-10
// probe's filter was `[^A-Za-z0-9 .,:;()\[\]/_@-]` and did mangle base64 by excluding `+` and `=` — but
// a hex-encoded secret is `[0-9a-f]` and an alphanumeric credential is `[A-Za-z0-9]`, so both survive
// that filter too. NO character-class filter can separate a secret from legitimate text, because the
// secret is not distinguishable by shape. It is distinguishable by VALUE, which is why the control that
// does the work is the write hook below, matching against values this process actually holds.
//
// Kept because control-character stripping and a length bound are worth having on their own: they stop
// a serialised request body riding inside a "message" and stop terminal escapes reaching a log.
function constructedText(s, max = 300) {
  return scrubSecrets(String(s ?? ""))
    .replace(/[^\x20-\x7E]/g, ".")
    .slice(0, max);
}

// AN ERROR BECOMES A MESSAGE WE BUILD — never a serialised object. `String(err)` and `err.stack` both
// stay clear of `err.config`, but a JSON serialisation of the error does not, and neither does logging
// the object itself and letting the console formatter walk it.
function safeErrorMessage(err, fallback = "error") {
  if (!err) return fallback;
  const code = err.code ? ` (${String(err.code).slice(0, 40)})` : "";
  const status = err.response && err.response.status ? ` (HTTP ${err.response.status})` : "";
  return constructedText(`${err.message || fallback}${code}${status}`);
}

// The env NAMES keep their R12_ prefix on purpose. `docs/deploy-bundle-gate.sh` refuses a deploy whose
// .env defines either of them, and renaming the variables here without renaming them there would leave
// the gate checking for a key nothing sets any more — a check that cannot fail. Round numbers are not
// worth that.
const LEAK_DISABLED = process.env.R12_LEAK_PROBE === "1" ? String(process.env.R12_DISABLE || "") : "";

// ── CANONICAL-FORM MATCHING (R-13) ────────────────────────────────────────────────────────────────
//
// The enumerated forms above catch what someone thought of. This decodes instead: take the outbound
// text, apply the transforms a program uses when it re-encodes a value, and look for the RAW secret in
// the result. `base64url` then needs no entry of its own — it decodes to the same bytes as `base64`,
// and so does any composition of transforms, up to the depth searched.
//
// BOUNDED, because this runs on every write to stdout and stderr. Derivation reads at most the first
// CANON_INPUT_MAX characters and at most CANON_RUNS_MAX encoded runs per pass, to CANON_DEPTH passes.
// The cheap literal pass always sees the whole text. Those limits are the honest edge of this control:
// a secret encoded three transforms deep, or sitting past 16 KB inside a single write, is not found by
// decoding — it is found only if one of its enumerated forms appears literally.
const CANON_INPUT_MAX = 16384;
const CANON_RUNS_MAX = 24;
const CANON_DEPTH = 2;
const B64ISH = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
const HEXISH = /[0-9a-fA-F]{16,}/g;

// One JSON unescaping pass, scanned left to right rather than re-quoted and handed to JSON.parse.
// The obvious version — JSON.parse(`"${src.replace(/"/g, '\\"')}"`) — corrupts exactly the input that
// matters: in a DOUBLE-escaped string the quote is already preceded by a backslash, so escaping every
// quote again produces `\\"` and the parse either throws or yields a different string. Measured: it
// let the double-JSON form through while every other encoding was caught. A scanner has no such
// dependence on what the surrounding text happens to contain, and applying it twice unwraps double
// escaping, which is what CANON_DEPTH is for.
function jsonUnescapeOnce(s) {
  let out = "";
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c !== "\\") { out += c; continue; }
    const n = s[i + 1];
    if (n === undefined) { out += c; break; }
    i += 1;
    if (n === "n") out += "\n";
    else if (n === "t") out += "\t";
    else if (n === "r") out += "\r";
    else if (n === "b") out += "\b";
    else if (n === "f") out += "\f";
    else if (n === "u") {
      const h = s.slice(i + 1, i + 5);
      if (/^[0-9a-fA-F]{4}$/.test(h)) { out += String.fromCharCode(parseInt(h, 16)); i += 4; }
      else out += "\\u";
    } else out += n;                 // \" \\ \/ and anything else: the escaped character itself
  }
  return out;
}

function derivations(text) {
  const out = [];
  const src = text.length > CANON_INPUT_MAX ? text.slice(0, CANON_INPUT_MAX) : text;
  if (src.includes("%")) { try { out.push(decodeURIComponent(src)); } catch { /* malformed escape */ } }
  if (src.includes("\\")) { const u = jsonUnescapeOnce(src); if (u !== src) out.push(u); }
  let m;
  let n = 0;
  B64ISH.lastIndex = 0;
  while (n < CANON_RUNS_MAX && (m = B64ISH.exec(src)) !== null) {
    n += 1;
    const run = m[0];
    try { const d = Buffer.from(run, "base64").toString("utf8"); if (d) out.push(d); } catch { /* undecodable */ }
    if (/[-_]/.test(run)) { try { const d = Buffer.from(run, "base64url").toString("utf8"); if (d) out.push(d); } catch { /* undecodable */ } }
  }
  n = 0;
  HEXISH.lastIndex = 0;
  while (n < CANON_RUNS_MAX && (m = HEXISH.exec(src)) !== null) {
    n += 1;
    try { const d = Buffer.from(m[0], "hex").toString("utf8"); if (d) out.push(d); } catch { /* undecodable */ }
  }
  return out;
}

const hitsLiterally = (t) => SECRET_RAW.some((r) => t.includes(r)) || SECRET_FORMS.some((f) => t.includes(f));

// One scan that decides whether decoding could find anything at all. Every derivation needs either a
// percent sign, a backslash, or a long run from the base64/hex alphabets; with none of the three present
// the decoders can only return the input unchanged, so the work is skipped. This matters because the
// hook is on the path of EVERY write to stdout and stderr — an ordinary log line now costs one regex
// test rather than four scans and up to 48 buffer decodes. Hex runs are a subset of the run class below,
// so the single test covers them.
const DERIVABLE = /[%\\]|[A-Za-z0-9+/_-]{16,}/;

function containsSecret(text) {
  if (!SECRET_FORMS.length) return false;
  if (hitsLiterally(text)) return true;
  if (LEAK_DISABLED === "canon") return false;
  if (!DERIVABLE.test(text)) return false;
  // The frontier is MULTIPLICATIVE — every derivation of every derivation — so it needs a total budget
  // and not just a per-pass cap. Measured on a 32 KB blob of long alphanumeric ids it produces 48
  // strings in 0.6 ms and collapses to zero at depth 2, because decoded garbage rarely holds another
  // long run. That is a measurement on one input, not a property; this budget makes it a property. A
  // control on the log path that can be made slow by the contents of a log line is an availability bug
  // wearing a security badge.
  let budget = CANON_RUNS_MAX * 8;
  let frontier = [text];
  for (let d = 0; d < CANON_DEPTH && frontier.length && budget > 0; d += 1) {
    const next = [];
    for (const t of frontier) {
      for (const v of derivations(t)) {
        if (hitsLiterally(v)) return true;
        if (budget-- > 0) next.push(v);
      }
    }
    frontier = next;
  }
  return false;
}

// ── THE STREAMING HOLD-BACK (R-13) ────────────────────────────────────────────────────────────────
//
// A per-chunk hook inspects each write in isolation, so a secret split across two `write` calls matches
// neither half and lands whole in the log. The audit demonstrated exactly that, and it is the
// structural gap rather than another missing encoding.
//
// Detection alone is not enough: by the time the completing chunk arrives, the first half has already
// been emitted. So the trailing bytes are HELD when — and only when — they are a prefix of some known
// form. Ordinary log text ends mid-prefix essentially never, so nothing is delayed in the normal case,
// and the held region is bounded by the longest form.
const FORM_PREFIXES = new Set();
let MAX_FORM_LEN = 0;
for (const f of SECRET_FORMS) {
  if (f.length > MAX_FORM_LEN) MAX_FORM_LEN = f.length;
  for (let i = 1; i < f.length; i += 1) FORM_PREFIXES.add(f.slice(0, i));
}
function heldTailLength(text) {
  const max = Math.min(text.length, Math.max(0, MAX_FORM_LEN - 1));
  for (let n = max; n > 0; n -= 1) if (FORM_PREFIXES.has(text.slice(text.length - n))) return n;
  return 0;
}

// THE WRITE HOOK — the last line of defence, and the control that actually does the work.
//
// WHAT IT DOES, stated as behaviour rather than as impossibility: before a chunk reaches stdout or
// stderr it is joined to any held tail and tested, literally against every enumerated form and by
// decoding to CANON_DEPTH; on a match the write is suppressed. Bytes that could begin a form are held
// until the following write resolves them. What it does NOT do is bounded above — the limits are
// stated there, not hidden behind the word "any".
//
// THE PROBE EXITS 3 HERE. A SERVER MUST NOT, and the difference is the point: a probe that aborts costs
// one re-run, while a server that aborts hands a remote kill to whoever can reach the leak path — and
// the paths most likely to leak are error paths an unauthenticated caller can provoke. So the write is
// SUPPRESSED and replaced with a loud constructed marker plus a counter. The event stays visible; the
// process stays up.
// R12_DISABLE exists so each control can be proven to FAIL when removed — a guard that has only ever
// passed is indistinguishable from one that cannot fire. It is honoured ONLY when the leak probe is also
// on, so setting it alone in a deployment disables nothing.
let secretWriteBlocks = 0;
let serverListening = false;                       // declared HERE, not beside app.listen: the process
                                                   // handlers below read it and can fire during module
                                                   // evaluation, when a later `let` is still in its TDZ
                                                   // and touching it would throw inside the handler.
const streamTails = { stdout: "", stderr: "" };

if (SECRET_FORMS.length && LEAK_DISABLED !== "hook") {
  for (const stream of ["stdout", "stderr"]) {
    const original = process[stream].write.bind(process[stream]);
    process[stream].write = (chunk, ...rest) => {
      const text = typeof chunk === "string" ? chunk : (Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk));
      const combined = LEAK_DISABLED === "tail" ? text : streamTails[stream] + text;
      if (containsSecret(combined)) {
        streamTails[stream] = "";
        noteSecretWriteBlock();
        return original(`[CREDENTIAL-BLOCKED] a write to ${stream} contained a secret and was suppressed `
          + `(block #${secretWriteBlocks}). Fix the leak path; this guard is not the fix.\n`, ...rest);
      }
      if (LEAK_DISABLED === "tail") return original(text, ...rest);
      const hold = heldTailLength(combined);
      streamTails[stream] = hold ? combined.slice(combined.length - hold) : "";
      // Always call through, even with an empty string, so the encoding/callback arguments keep their
      // semantics and a caller waiting on the write callback is not stranded.
      return original(hold ? combined.slice(0, combined.length - hold) : combined, ...rest);
    };
  }
}

// ── SURFACING THE COUNTER (R-13) ──────────────────────────────────────────────────────────────────
//
// The marker used to go to the stream it had just suppressed, and the counter went nowhere at all. A
// suppressed write nobody notices is a silent failure with extra steps.
//
// TWO SINKS, because neither is sufficient alone. The `/health` field is machine-pollable by whatever
// already watches the service, but it is in-memory and a restart erases it — a block that fired and
// then rolled over would leave no trace. The audit ledger is durable and is the artefact an operator
// actually reviews, but nobody polls it. Together they cover both "is it happening now" and "did it
// ever happen".
//
// THE BLOCKED TEXT IS NOT RECORDED, to either sink. The count and the fact are the signal; the payload
// is the thing being suppressed, and writing it to the ledger would move the leak rather than close it.
let pendingBlockRecords = 0;
let recordingBlock = false;
function flushSecretWriteBlocks() {
  // appendAudit and the stores it touches are declared far below this block, so before the server is
  // listening they are still in their temporal dead zone. Blocks are counted immediately and recorded
  // once there is somewhere to record them; the listen callback drains anything from boot.
  if (!serverListening || recordingBlock || !pendingBlockRecords) return;
  const n = pendingBlockRecords;
  pendingBlockRecords = 0;
  recordingBlock = true;                           // saveAuditLog can console.error, which re-enters the
  try {                                            // write hook; without this guard a failing ledger
    appendAudit(null, "security",                  // write would recurse until the stack ran out.
      `credential write blocked ${n} time(s); ${secretWriteBlocks} since start. `
      + `The blocked text is deliberately not recorded.`);
  } catch { pendingBlockRecords += n; }             // the ledger must never take the process down
  finally { recordingBlock = false; }
}
function noteSecretWriteBlock() {
  secretWriteBlocks += 1;
  if (LEAK_DISABLED === "surface") return;
  pendingBlockRecords += 1;
  flushSecretWriteBlocks();
}

// PROCESS HANDLERS. There were none, so an unhandled rejection anywhere printed whatever it held —
// and an axios rejection holds `err.config.data`. These scrub, and what they do next depends on
// whether the server has reached `listen`.
//
// THE DIVIDING LINE IS `listen`, AND HERE IS WHY IT IS THE RIGHT ONE. R-12 made these handlers
// non-fatal so that one request's unhandled rejection could not take the server down for everyone.
// That is a real gain and it still holds. But applied before the server is serving it produced
// something worse than a crash: the audit found that a bad Azure config threw during module
// evaluation, the handler swallowed it, and the process stayed alive having never called `listen`.
// Systemd reports active, the restart counter stays at zero, and any monitor that checks for a running
// process reports healthy — while nothing is being served.
//
// `listen` is the line because it is the point where "alive" starts to mean "useful". Before it, the
// process has no work in flight, nobody is depending on it, and a failure is by definition a startup
// failure — exiting is correct and lets the supervisor do its job. After it, a failure belongs to one
// request and killing the process punishes every other caller. "Fatal" is a judgement, and this is the
// judgement: not the severity of the error, but whether anything is depending on the process yet.
if (LEAK_DISABLED !== "process") {
  const onFailure = (label, err, fallback) => {
    console.error(`[${label}] ` + safeErrorMessage(err, fallback));
    if (!serverListening && LEAK_DISABLED !== "exit") {
      // The held tail is discarded rather than flushed: it is at most MAX_FORM_LEN-1 characters, it is
      // held precisely because it could begin a secret, and emitting it on the way out to save a
      // fragment of a log line is the wrong trade.
      console.error(`[${label}] raised before listen — the process cannot serve, so exiting 1 `
        + `rather than idling as a healthy-looking process that answers nothing.`);
      process.exit(1);
    }
  };
  process.on("unhandledRejection", (reason) => onFailure("unhandledRejection", reason, "unknown rejection"));
  process.on("uncaughtException", (err) => onFailure("uncaughtException", err, "unknown exception"));
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Every persistent JSON store lives under ONE base, resolved independently of __dirname. Otherwise a
// backend launched from a git worktree (.../worktrees/x/server/data) and one launched from the main
// checkout (.../server/data) read DIFFERENT stores — split-brain: sign-ins, roles and engagements
// silently diverge by which directory `node server/index.js` was started from. Mirrors SESSION_DIR
// (below): env override + a checkout-independent default. Override with DATA_DIR in prod for a
// persistent path.
//
// MIGRATION (SEED_DATA_DIR): seeding an empty base from this checkout's legacy server/data is a
// one-time and IRREVERSIBLE act — the "already populated" guard means a later, correct launch will
// NOT backfill, so a first-launch from a STALE checkout would permanently seed the wrong store and
// silently lose the canonical accounts/engagements/audit-log. So seeding is gated behind an explicit
// SEED_DATA_DIR=1 opt-in and names its source + account count loudly; an unflagged empty-base launch
// ABORTS STARTUP (exit 1) with a loud error rather than continuing — because the load functions below
// seed in-code DEFAULTS for missing files, which would populate (poison) the empty base and make a
// later, correct SEED_DATA_DIR=1 launch a no-op (the guard sees it "already populated"). Exiting keeps
// the base pristine so the migration stays deliberate. To migrate: confirm which checkout holds the
// canonical store, then launch the backend FROM THAT checkout once with SEED_DATA_DIR=1.
const DATA_DIR = process.env.DATA_DIR || path.join(os.tmpdir(), "kozman-data");
const LEGACY_DATA_DIR = path.join(__dirname, "data");
(function seedDataDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.readdirSync(DATA_DIR).some((f) => f.endsWith(".json"))) return; // already populated — never overwrite
    if (path.resolve(DATA_DIR) === path.resolve(LEGACY_DATA_DIR) || !fs.existsSync(LEGACY_DATA_DIR)) return;
    const legacyJson = fs.readdirSync(LEGACY_DATA_DIR).filter((f) => f.endsWith(".json"));
    if (!legacyJson.length) return;
    let accounts = "?";
    try { const a = JSON.parse(fs.readFileSync(path.join(LEGACY_DATA_DIR, "accounts.json"), "utf8")); accounts = Array.isArray(a) ? a.length : "?"; } catch { /* no/invalid accounts.json */ }
    if (process.env.SEED_DATA_DIR !== "1") {
      console.error(
        `\n[data] REFUSING to auto-seed an empty DATA_DIR (one-time, irreversible migration) — ABORTING STARTUP.\n` +
        `       base:   ${DATA_DIR}\n` +
        `       source: ${LEGACY_DATA_DIR}  (${legacyJson.length} files, accounts=${accounts})\n` +
        `       Confirm this source is the CANONICAL store, then relaunch FROM THAT checkout with\n` +
        `       SEED_DATA_DIR=1 to seed. (Starting anyway would poison the base with in-code defaults.)\n`
      );
      process.exit(1);
    }
    console.warn(`[data] SEEDING DATA_DIR from ${LEGACY_DATA_DIR}: ${legacyJson.length} files, accounts=${accounts} -> ${DATA_DIR}`);
    for (const f of legacyJson) fs.copyFileSync(path.join(LEGACY_DATA_DIR, f), path.join(DATA_DIR, f));
  } catch (err) { console.error("Failed to seed DATA_DIR:", err.message); }
})();

const isProd = process.env.NODE_ENV === "production";

if (isProd && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16)) {
  console.error("FATAL: SESSION_SECRET must be set to at least 16 characters in production.");
  process.exit(1);
}

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
// API port: pin to 5000 in dev (the Vite proxy target) so a harness-injected PORT
// can't hijack it; honor API_PORT then PORT in production for host compatibility.
const port = process.env.API_PORT || (isProd ? (process.env.PORT || 5000) : 5000);
const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
const graphScopes = ["User.Read", "Mail.Read"];
const msalClient = new ConfidentialClientApplication({
  auth: {
    clientId: process.env.AZURE_CLIENT_ID || "",
    authority: `https://login.microsoftonline.com/${process.env.AZURE_TENANT_ID || "common"}`,
    clientSecret: process.env.AZURE_CLIENT_SECRET || ""
  }
});
let odooSessionCache = null;
const odooCache = new Map();

// ── R-32 / UID 1616 — PERSISTED NOTIFICATION STORE. Newest first, capped. ───────────────────────
//
// This was in-memory only, so every deploy, restart and crash emptied the tray for everyone. The daily
// overdue digest fires into it; anything unread between restarts was gone with no record it existed.
//
// `const` IS DELIBERATE. loadNotifications SPLICES into this array rather than rebinding it, so every
// reader and writer elsewhere in this file keeps pointing at the same object. Rebinding would work today
// and break silently the first time something captures the array.
const notifications = [];
let notificationSeq = 1;
// RETENTION — TWO RULES, AND THE SECOND IS NEW BECAUSE PERSISTENCE MADE AGE POSSIBLE.
//   count  newest 200. ALREADY EXISTED, in pushNotification below, and is unchanged. The brief expected
//          nothing to be pruning the tray; the cap was there. It simply never bound, because a restart
//          emptied the array long before 200 entries accumulated.
//   age    90 days. NEW. Before this round an entry could not GET old — the process cleared it. Persisted,
//          an unread digest from a year ago would sit in the tray forever, and a tray that grows without
//          bound is a different defect rather than a fixed one.
// Both applied in ONE function, called on load and on every push, so the two paths cannot disagree about
// what the tray holds. Retention is also the reason the file cannot grow without bound on disk.
const NOTIFICATION_MAX_ENTRIES = 200;
const NOTIFICATION_MAX_AGE_DAYS = 90;
function retainNotifications() {
  const cutoff = Date.now() - NOTIFICATION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  let dropped = 0;
  for (let i = notifications.length - 1; i >= 0; i -= 1) {
    const t = Date.parse(notifications[i]?.createdAt);
    // An UNPARSEABLE date is KEPT: `NaN < cutoff` is false, so such an entry survives by ordinary JS
    // semantics and still falls off the count cap in the normal way. Retention must never be the route by
    // which a record is lost because its timestamp is malformed.
    //
    // An explicit `Number.isFinite(t) &&` guard stood here. IT WAS UNREACHABLE, and the mutation harness
    // is what established that — a mutant inverting it could not turn a single row red. Neither caller can
    // deliver an unparseable date: the loader's per-entry normaliser repairs `createdAt` before this runs,
    // and pushNotification stamps `new Date().toISOString()`. So the guard asserted a property the
    // structure already enforced upstream, which reads as a tested branch and is not one. Removed; the NaN
    // behaviour it was duplicating is stated instead.
    if (t < cutoff) { notifications.splice(i, 1); dropped += 1; }
  }
  if (notifications.length > NOTIFICATION_MAX_ENTRIES) {
    dropped += notifications.length - NOTIFICATION_MAX_ENTRIES;
    notifications.length = NOTIFICATION_MAX_ENTRIES;
  }
  return dropped;
}
// THE ONE WRITE PATH. Every mutation of `notifications` calls this and nothing else writes the file.
// It goes through writeStoreFile — the same boundary every other store uses — which is what makes it
// possible to govern every store write (neutralisation, mkdir, error handling) in a single place.
// On a timer this would be lossy by design: the window between the last flush and a crash is exactly the
// defect being fixed, only smaller. So it is called on mutation.
function saveNotifications() {
  return writeStoreFile(NOTIFICATIONS_PATH, notifications);
}
// THE FOURTH RECORD WRITER (found by the class sweep, not by a finding).
//
// The comment three sinks up said "exactly two functions write a permanent record". That was wrong when
// it was written and it is wrong in a third way now: this is a record writer too — 25 call sites, a
// rendered surface (the notifications tray), and until this commit NO character class and NO bound at
// all. Caller text reaches it directly, including an Odoo-resolved task name and a client's own update
// snippet. It escaped every previous round because no finding happened to name it, which is precisely
// the failure mode "enumerate the class" exists to prevent.
//
// Neutralised as a single-line record, like the ledger: a notification is one line in a tray, and a
// newline in it is a rendering artefact rather than content.
//
// THE BOUND IS DERIVED FROM THE INGRESS BOUNDS IT MUST EXCEED, NOT CHOSEN AS A LITERAL (AUD-R6-F-8).
// The sentence that stood here — "bounded generously, well above any message this application composes,
// so the guard cannot silently truncate a legitimate one" — was written in the same diff that
// established the rule that a comment may assert a structural property only when the structure enforces
// it, and was false when written. Measured: a 500-code-point send-back reason, which is exactly
// FREE_NOTE_MAX and therefore exactly what this application's own ingress admits, composed a 533-cp
// notification and reached the assignee's tray cut to 400 with an ellipsis. Truncation began at a reason
// of roughly 369 characters. The full reason survived in the Odoo chatter body, so the reader could not
// tell a truncated instruction from a complete one.
//
// So the relation is arithmetic instead of aspirational. The largest message this application composes
// is: fixed prose, plus at most two Odoo-resolved names, plus one free-text note at its own ingress
// bound. The names are unbounded at their source, so they are bounded WHERE THEY ARE COMPOSED IN, by
// notifName() — which is what makes the sum a derivation rather than a hope. The constants are declared
// with the other record bounds below, because NOTIFICATION_MESSAGE_MAX is a function of FREE_NOTE_MAX
// and a `const` cannot be read before it is initialised; nothing calls this function before then.
// AN ID, OR NULL — and never 0. `Number(null)` is 0 and `Number.isSafeInteger(0)` is true, so a field
// that defaults to null passes a bare safe-integer check and stores 0. That is what made the notification
// resolver below unreachable for two rounds: the ternary always took its first branch, every mention
// stored `targetAccountId: 0`, and the readers were right only by accident, because 0 is falsy.
// Every id in this app — account, task, project — starts at 1, so the positivity test is what makes a
// default distinguishable from a value. ONE primitive for all of them: the sweep that followed F1 found
// the same shape on the notification loader's taskId and projectId, and two spellings of "is this an id"
// is how the next one gets missed.
function asPositiveId(value) {
  if (value === null || value === undefined || value === "") return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
// Exactly one ACTIVE account with this display name, or null. Ambiguity resolves to nothing rather than
// to the first match: two people with one name is precisely the case where guessing is the defect.
function resolveAccountIdByName(name) {
  const key = String(name || "").trim().toLowerCase();
  if (!key) return null;
  const hits = accounts.filter((a) => a.status === "active" && String(a.name || "").trim().toLowerCase() === key);
  return hits.length === 1 ? asPositiveId(hits[0].id) : null;
}
function pushNotification({ type, message, taskId = null, projectId = null, audience = "managers", targetUser = null, targetAccountId = null, dedupeKey = null, closingManagerAccountId = null }) {
  if (dedupeKey) {
    const prior = notifications.find((row) => row.dedupeKey === dedupeKey);
    if (prior) return prior;
  }
  const priorNotifications = notifications.slice();
  const priorSequence = notificationSeq;
  const entry = {
    id: notificationSeq++,
    type,
    message: neutraliseForLedger(message, NOTIFICATION_MESSAGE_MAX),
    taskId,
    projectId,
    audience, // "managers" | "operations" | "owners" | "all"
    targetUser, // when set, delivered ONLY to this user (by name) — e.g. an @mention
    // RESOLVE THE NAME TO AN ACCOUNT ID AT WRITE TIME. A name is writable by any manageMembers holder, so
    // a row addressed by name alone is a row somebody can rename themselves into. When exactly one active
    // account carries this name, the id is what the row is addressed by from here on, and the name stays
    // only for display. Ambiguous or unknown names keep the name-only shape, where the reader's bound
    // (addressedByLegacyName) applies.
    targetAccountId: asPositiveId(targetAccountId) ?? resolveAccountIdByName(targetUser),
    closingManagerAccountId: asPositiveId(closingManagerAccountId),   // role split: the one closing PM, or nobody
    dedupeKey: dedupeKey ? String(dedupeKey) : null,
    createdAt: new Date().toISOString(),
    read: false,   // legacy shared flag, never set now (1888)
    readBy: {}     // 1888: { "<accountId>": ISO time } — per person
  };
  notifications.unshift(entry);
  retainNotifications();   // R-32: was `if (notifications.length > 200) notifications.length = 200;` —
                           // the same count cap, moved into the one function that also applies the age cap.
  if (!saveNotifications()) {
    // 1878: restore IN PLACE. `notifications` is const (see its declaration), so the old
    // `notifications = priorNotifications;` threw, leaving the unsaved row in memory and the sequence advanced.
    notifications.splice(0, notifications.length, ...priorNotifications);
    notificationSeq = priorSequence;
    return null;
  }                        // R-32/1616: on mutation, not on a timer.
  return entry;
}

// Legacy per-manager auto-assign templates: { [managerUserId]: { [stageName]: [employeeUserId,...] } }.
// Legacy per-manager auto-assign store (assign-templates.json) was removed 2026-06-29; its configs were
// migrated into named-templates.json (via `defaultForManagerId`). createTemplateTasks uses only those.

// T8: named, reusable assignment templates (saved from a project, applied to any project with one click).
const NAMED_TEMPLATES_PATH = path.join(DATA_DIR, "named-templates.json");
let namedTemplates = [];
try {
  if (fs.existsSync(NAMED_TEMPLATES_PATH)) namedTemplates = JSON.parse(fs.readFileSync(NAMED_TEMPLATES_PATH, "utf8")) || [];
} catch (err) {
  console.error("Failed to load named templates:", err.message);
}
let namedTemplateSeq = namedTemplates.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0);
function saveNamedTemplates() {
  try {
    fs.mkdirSync(path.dirname(NAMED_TEMPLATES_PATH), { recursive: true });
    return writeStoreFile(NAMED_TEMPLATES_PATH, namedTemplates, { atomic: true });
  } catch (err) {
    console.error("Failed to save named templates:", err.message);
    return false;
  }
}
// The three assignment-template routes change the in-memory list, then write it. They used to answer success
// whatever the write did (writeStoreFile never throws), so a template could look saved and vanish at the next
// restart (the operator's early fix, 22 Sep). A failed write now puts the list back and answers 500.
function namedTemplatesSnapshot() { return { list: JSON.parse(JSON.stringify(namedTemplates)), seq: namedTemplateSeq }; }
function namedTemplatesSaveFailed(res, snapshot) {
  if (saveNamedTemplates()) return false;
  namedTemplates = snapshot.list; namedTemplateSeq = snapshot.seq;
  res.status(500).json({ code: "SAVE_FAILED", error: "The template could not be saved. Nothing was changed; try again." });
  return true;
}

// Audit / activity log — a chronological record of governance-relevant changes (who did what, when, to which resource).
// For an audit/advisory firm this is the in-app accountability trail: role/permission edits, automation toggles,
// service & template changes, invites, approvals, email-config and recurring-engagement changes.
const AUDIT_LOG_PATH = path.join(DATA_DIR, "audit-log.json");
let auditLog = [];
try { if (fs.existsSync(AUDIT_LOG_PATH)) auditLog = JSON.parse(fs.readFileSync(AUDIT_LOG_PATH, "utf8")) || []; } catch (err) { console.error("Failed to load audit log:", err.message); }
let auditSeq = auditLog.reduce((m, e) => Math.max(m, Number(e.id) || 0), 0);
// Reports the outcome (AUD-R6-F-15). This swallowed its own write failure into a console.error, and
// appendAudit ignored the outcome, so a route could destroy an authority-bearing row, fail to record it,
// and still answer 200 {"approved":true}. A sink that cannot say whether it wrote cannot carry the
// structural guarantee the approval helper asserts over it, so it says.
function saveAuditLog() {
  if (["unwritable", "unavailable"].includes(String(process.env.WORKSPACE_FAIL_AUDIT || ""))) return false;
  try { return writeStoreFile(AUDIT_LOG_PATH, auditLog); }
  catch (err) { console.error("Failed to save audit log:", err.message); return false; }
}
// category = role|automation|service|template|approval|invite|email|recurring|security; message = human action text (actor is shown alongside in the UI).
// Actor is read from common existing body fields (actorName/approverName/submittedBy/invitedBy) or an x-actor-name header, falling back to "System".
// ── THE RECORD SINKS ──────────────────────────────────────────────────────────────────────────────
// Caller-influenced text is neutralised AT THE SINK rather than at the call sites, so that adding a
// route does not require remembering to neutralise. Per-route application is what produced AUD-R1-B-2.
//
// THE DEFINITION FIRST, THE LIST SECOND (AUD-R6-F-9). A record sink is any function that PERSISTS OR
// TRANSMITS caller-influenced text to a surface outside this process. That is the property; the list
// below is what satisfies it today, and it has been short at every single count — two, then four, and
// four was still short by three.
//
//   appendAudit()                  -> the append-only ledger              (neutralised)
//   executeOdoo()                  -> every string in a create/write vals (neutralised, default-on)
//   pushNotification()             -> the notifications tray              (neutralised, derived bound)
//   saveAccounts()                 -> accounts.json                       (neutralised — was MISSING)
//   sendInviteEmail()              -> an SMTP message we compose in HTML   (escaped at the boundary —
//                                                                          was MISSING, and composed
//                                                                          raw markup from caller text)
//   contentDispositionAttachment() -> a response header                   (encoded to the header's own
//                                                                          grammar — was NAMED as the
//                                                                          uncovered sink, but by one of
//                                                                          its CONSUMERS rather than by
//                                                                          the field that stores it)
//
// STILL UNCOVERED, named because silence reads as coverage: named-templates.json, service-templates.json
// and project-managers.json persist operator-editable text with no neutralisation, and the emailDraft
// composed for the Outlook path is transmitted text this application assembles. The count is NOT
// asserted complete and never has been in this file's favour.
//
// This block previously read "Exactly two functions write a permanent record", naming appendAudit and
// postKwargs. That sentence was false when written and was falsified twice more afterwards: postKwargs
// was not the only door to a chatter body (mail.message.write bypassed it, AUD-R4-B-1), and
// pushNotification was a writer nobody had counted at all. It is deleted rather than annotated —
// a file carrying both a claim and its correction has been annotated, not corrected, and the next
// reader greps and finds whichever comes first.
//
// The general rule this file keeps re-learning, restated with the part that was missing: a comment may
// assert a structural property only when the structure enforces it — and where the structure cannot,
// the DEFAULT must carry what the list cannot. An allowlist of length n whose default is pass-through
// is the same defect at n as at 1.

// THE TASK STATE VOCABULARY, as an allow-list of OPEN states (AUD-R4-F-8).
//
// Odoo's `project.task.state` is a selection whose terminal members are `1_done` and `1_canceled`; every
// live member is prefixed `0N_`. Both forms are honoured on purpose: the explicit set documents what this
// codebase actually knows and is what a reader checks, while the pattern keeps a state Odoo adds later
// under the same convention from silently becoming a LOCKOUT. Over-refusal is rated equal in standing to
// under-refusal here, and a bare `has()` on a hand-written set is how that direction fails.
//
// Anything else — null, "", false, an absent field, an absent row, an unrecognised string — is NOT open,
// and every caller must treat "not open" as deny rather than as "not closed".
const CLOSED_TASK_STATES = new Set(["1_done", "1_canceled"]);
const OPEN_TASK_STATES = new Set(["01_in_progress", "02_changes_requested", "03_approved", "04_waiting_normal"]);
function isOpenTaskState(state) {
  if (typeof state !== "string" || !state) return false;
  if (CLOSED_TASK_STATES.has(state)) return false;
  return OPEN_TASK_STATES.has(state) || /^0\d_/.test(state);
}
// Ticket 1850: the staff "is this task done" predicate, ONE copy for the dashboard KPIs, the daily overdue scan
// and the automation recipes. Done = Odoo state 1_done / 1_canceled (what every completion path in the app
// writes; it leaves the stage alone) OR a stage named like an ending — the browser's staff fallback
// (src/lib/taskStatus.js isTaskDone). A caller must REQUEST `state` in its search_read, or the state half
// never fires and completed tasks read as open.
function odooTaskIsDone(task) {
  return CLOSED_TASK_STATES.has(task?.state) || /done|closed|complete|cancel/i.test(odooName(task?.stage_id));
}

const FREE_NOTE_MAX = 500;
const LEDGER_MESSAGE_MAX = 300;
// Named rather than left as a literal inside appendAudit, because the redaction filter has to know both
// ledger bounds to recognise a truncated leaf (AUD-R6-F-11) — a bound is part of an encoding, and a
// value nobody can name is a value nobody can compare against.
const LEDGER_FACTS_MAX = 200;
const CHATTER_BODY_MAX = 10000;   // generous: bounds a permanent record without truncating a real update
// The notification tray's bound, DERIVED (AUD-R6-F-8) — see the block above pushNotification.
const NOTIFICATION_FIXED_MAX = 120;  // the longest fixed prose any composed notification carries
const NOTIFICATION_NAME_MAX = 200;   // one Odoo-resolved task / project / lead / milestone name
const NOTIFICATION_MESSAGE_MAX = NOTIFICATION_FIXED_MAX + 2 * NOTIFICATION_NAME_MAX + FREE_NOTE_MAX;
// Bound an Odoo-resolved name at the point it enters a notification, so the sum above holds. Code-point
// safe, like every other bound here — `slice` splits surrogate pairs (AUD-R1-F-9, and AUD-R6-N-8 is a
// live example of the same mistake made by a caller rather than by a sink).
function notifName(value, max = NOTIFICATION_NAME_MAX) {
  return boundCodePoints(value ?? "", max);
}

// A NEUTRALISER FOR HUMAN-AUTHORED TEXT IS DEFINED BY WHAT IT PERMITS (AUD-R4-B-2).
// The previous version denied all of `\p{Cf}`, reasoning that U+202E RIGHT-TO-LEFT OVERRIDE lives there.
// So do U+200D ZERO WIDTH JOINER and U+200C ZERO WIDTH NON-JOINER, which are not attacks — they are
// ordinary CONTENT *inside* a grapheme. Denying them turned 🧑‍💻 into "🧑 💻" and would break Arabic and
// Persian shaping, on the records of an Egyptian firm.
//
// The sentence that used to sit here — "Only the characters that can make a line RENDER as something
// other than what it says are denied" — is DELETED rather than annotated, because AUD-R6-F-5 falsified
// it by measurement: inverting the denial to the Unicode property newly denied 189 code points, of which
// 34 were the intended fix and 155 were not in that class at all. Among them were U+0890 ARABIC POUND
// MARK ABOVE and U+0891 ARABIC PIASTRE MARK ABOVE — currency notation, on the records of an Egyptian
// firm — silently removed at rest from a chatter body, an audit-log message and a free-note reason.
// The denial is a broad property; the permitted list is what is actually claimed, and it is below.
// CORRECTED (AUD-R5-B-2). The principle above was right; the implementation was backwards. It
// hand-enumerated the DENIED side as two ranges, and those ranges missed 3 of Unicode's 12 Bidi_Control
// members (U+061C ARABIC LETTER MARK, U+200E LRM, U+200F RLM) and 31 of the C1 controls — so both
// permanent-record sinks came out STRICTLY WEAKER than the \p{Cc}\p{Cf} version they replaced.
// Enumerating the denied side produced this finding, AUD-R1-F-11 before it, and AUD-R4-B-1 before that.
// Three times is a pattern, not bad luck.
//
// Inverted for good: deny the broad Unicode properties, and write the rescue as an explicit exception.
// A character Unicode adds to Cc, Cf, Zl or Zp is denied on the day it is added, with no action by
// anyone. The only list a human maintains is the short one of things positively decided to be content.
const RECORD_DENIED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
// THE RESCUE IS SIZED TO THE REPERTOIRE THIS FIRM'S RECORDS REQUIRE, NOT TO THE EXAMPLE IN FRONT OF THE
// AUTHOR (AUD-R6-F-5). The previous rescue was two members, chosen because an emoji and a Persian word
// were the cases being looked at when it was written; a member is absent only when its absence has been
// shown not to destroy content, never merely because its presence was not shown necessary.
//
// PERMITTED, each with its case, and each verified in BOTH directions by the sweep in
// docs/t1-r7-record-roundtrip-matrix.mjs:
//   U+200C ZWNJ, U+200D ZWJ                content INSIDE a grapheme — emoji sequences, Arabic/Persian
//                                          shaping. Not optional here.
//   U+0600..U+0605  ARABIC NUMBER SIGN, SIGN SANAH, FOOTNOTE MARKER, SIGN SAFHA, SIGN SAMVAT,
//                   NUMBER MARK ABOVE      prepended concatenation marks: they render AS a mark over the
//   U+06DD  ARABIC END OF AYAH             digits that follow, so they render as exactly what they say
//   U+08E2  ARABIC DISPUTED END OF AYAH    and cannot be in the denied class by its own definition.
//   U+0890  ARABIC POUND MARK ABOVE        Egyptian currency notation. This is the finding.
//   U+0891  ARABIC PIASTRE MARK ABOVE      Egyptian currency notation. This is the finding.
//   U+070F  SYRIAC ABBREVIATION MARK       same construction, same argument; Syriac appears in Egyptian
//                                          Coptic-community records.
//   U+110BD, U+110CD KAITHI NUMBER SIGN(S) same construction. Kept for the CLASS, not for the script:
//                                          the rule is "prepended concatenation marks are content", and
//                                          a rule with an arbitrary hole in it is a list again.
//
// DENIED AND ACCEPTED EXPLICITLY — the members this denial removes that are NOT in the "renders as
// something other than what it says" class, each accepted on its own terms rather than swept along:
//   U+00AD SOFT HYPHEN, U+200B ZWSP, U+2060 WORD JOINER, U+180E MONGOLIAN VOWEL SEPARATOR
//        invisible line-break controls. Nothing readable is lost, and they are the standard way to
//        break a substring match — including the client-name redaction filter in THIS file, which is a
//        positive reason to deny rather than an incidental one.
//   U+2061..U+2064 invisible math operators, U+1D173..U+1D17A musical format,
//   U+1BCA0..U+1BCA3 shorthand format, U+13430..U+1343F Egyptian hieroglyph quadrat controls
//        outside the content types this application stores. If hieroglyph or musical text is ever a
//        record here, this is the line to revisit — named so the revisit has an address.
//   U+206A..U+206F deprecated format, U+FFF9..U+FFFB interlinear annotation
//        squarely IN the denied class: they alter digit shapes, symmetric swapping and which text is
//        displayed at all.
//   U+E0001 LANGUAGE TAG and bare U+E0020..U+E007F
//        a hidden-text channel. Rescued ONLY inside a subdivision-flag sequence, by context — see below.
//   U+FEFF is a byte-order artefact, and variation selectors need no entry at all because they are `Mn`,
//        so the denial never reaches them.
const RECORD_PERMITTED_FORMAT = new Set(
  [0x200c, 0x200d, 0x0600, 0x0601, 0x0602, 0x0603, 0x0604, 0x0605, 0x06dd, 0x070f, 0x0890, 0x0891, 0x08e2, 0x110bd, 0x110cd]
    .map((cp) => String.fromCodePoint(cp))
);
// A CONTEXTUAL RESCUE, because the members it rescues cannot be rescued as members. A subdivision flag
// is U+1F3F4 followed by tag characters and U+E007F CANCEL TAG; the same tag characters on their own are
// the canonical way to carry invisible text.
//
// THE COMMENT HERE USED TO SAY this was "the only form that keeps 🏴󠁧󠁢󠁳󠁣󠁴󠁿 whole WITHOUT OPENING THE
// CHANNEL", and the regex below did not implement that. It matches ANY tag characters between the flag
// and the terminator, so an arbitrary payload in that wrapper was copied through untouched into both
// permanent sinks — the audit produced a ledger row rendering as a black flag while carrying a word in
// invisible tag characters. Denial was structural and correct; the RESCUE was the hole, which is the
// more useful shape of the lesson: an exception carved out of a structural control is where the control
// stops being structural.
//
// WHAT IT DOES NOW: the shape is matched by the regex, and the match is preserved only if it is one of
// the sequences Unicode actually defines. `RGI_Emoji_Tag_Sequence` has exactly three members and has had
// three since tag sequences were introduced; anything else shaped like a flag is denied like any other
// tag characters. If Unicode adds a fourth, this denies it until the set is updated — that is a real
// limit, and it fails toward a flag degrading to a black flag rather than toward an open channel.
// Preserved spans are copied through untouched, which keeps the function idempotent: a second pass
// matches the same spans and leaves them alone again.
const EMOJI_TAG_SEQUENCE = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;
// Built from the codes rather than pasted as literals, so the file does not carry invisible characters
// that a reviewer cannot see and a diff cannot show honestly.
const RGI_EMOJI_TAG_SEQUENCES = new Set(
  ["gbeng", "gbsct", "gbwls"].map((code) =>
    `\u{1F3F4}${[...code].map((c) => String.fromCodePoint(0xe0000 + c.codePointAt(0))).join("")}\u{E007F}`)
);
// Zero-width things VANISH; spacing things become a space. Removing a zero-width character leaves the
// text around it intact, where replacing it with a space would break the grapheme it belonged to.
function denyRecordControlsIn(segment, keepNewlines) {
  return segment.replace(RECORD_DENIED, (ch) => {
    if (RECORD_PERMITTED_FORMAT.has(ch)) return ch;
    if (ch === "\n") return keepNewlines ? "\n" : " ";
    return /\p{Cf}/u.test(ch) ? "" : " ";
  });
}
function denyRecordControls(raw, { keepNewlines = false } = {}) {
  const s = String(raw ?? "");
  const re = new RegExp(EMOJI_TAG_SEQUENCE.source, EMOJI_TAG_SEQUENCE.flags);
  let out = "";
  let last = 0;
  for (let m; (m = re.exec(s)) !== null; ) {
    // R-14 (UID 1307): a matched span is preserved ONLY if it is a real subdivision flag. Anything else
    // shaped like one falls through to ordinary denial, which strips the tag characters and leaves the
    // black flag behind.
    const keep = RGI_EMOJI_TAG_SEQUENCES.has(m[0]);
    out += denyRecordControlsIn(s.slice(last, m.index), keepNewlines)
      + (keep ? m[0] : denyRecordControlsIn(m[0], keepNewlines));
    last = m.index + m[0].length;
  }
  return out + denyRecordControlsIn(s.slice(last), keepNewlines);
}

// ── R-14 / UID 1303 — NEUTRALISE AT THE WRITER, STRUCTURALLY ─────────────────────────────────────
//
// The two stores that were already clean were clean for a reason: `saveAccounts` neutralises before it
// serialises, and `appendAudit` neutralises as it builds the entry. Four stores did not, and the fix is
// to copy that REASON rather than add four more call sites.
//
// AND NOT AS A FIELD LIST. `neutraliseAccountText` walks ACCOUNT_TEXT_FIELDS, which is why UID 1305
// exists: `allowedPages` and `capabilities` are not on it, so a privilege write went in raw. A field list
// is a list a human maintains, and this round exists because of three of those. So this walks the whole
// value — every string at every depth, in arrays and nested objects, keys as well as values — and a field
// nobody enumerated is covered because nothing is enumerated.
//
// DELIBERATELY MINIMAL PER STRING: deny control and format characters, bound the length. No whitespace
// collapsing and no trimming, because these stores hold values where interior spacing is meaningful — an
// SMTP password may legitimately contain a space, and `.replace(/\s+/g, " ").trim()` would silently
// change it. NBSP is `Zs`, outside RECORD_DENIED, and survives; over-normalising is the regression the
// tenancy work would pay for.
//
// KEY COLLISIONS KEEP THE FIRST WRITER. Two keys differing only by a control character neutralise to the
// same key; the earlier one wins and the later is dropped, rather than the later silently overwriting a
// value that was written under a different name.
// R14_DISABLE exists so each half of UID 1303 can be proven to hold ALONE — a control demonstrated only
// alongside another is a control nobody has tested.
//
// THE COMMENT HERE CLAIMED "two independent reasons, because one of them is a string comparison". Both
// halves were false and the audit measured it (UID 1449). `docs/deploy-bundle-gate.sh` matched
// `^R12_(LEAK_PROBE|DISABLE)=` and this variable was never added, so there was one ply, not two. And the
// remaining ply was `NODE_ENV === "production" ? "" : ...`, which is ACTIVE when NODE_ENV is unset — it
// failed open on exactly the case the second control was supposed to cover, while disabling six
// capability gates and the store neutralisation.
//
// NOW: an explicit opt-in that has to be typed on purpose. Absent means inert, whatever NODE_ENV says,
// so there is no environment in which forgetting a variable turns the controls off. The deploy gate
// additionally refuses any R<n>_ probe variable by pattern rather than by name — see that script.
const R14_DISABLED = process.env.R14_ALLOW_DISABLE === "1" && process.env.NODE_ENV !== "production"
  ? String(process.env.R14_DISABLE || "")
  : "";

// Declared HERE rather than beside the other record constants 1800 lines below. `neutraliseStoreTree`
// runs from the store WRITERS, and a writer fires during module evaluation (the boot-time store
// migration), at which point a `const` declared later is still in its temporal dead zone and reading it
// throws — measured, as "Cannot access 'RECORD_FIELD_MAX' before initialization" on first boot. Same
// class as the R-13 `serverListening` placement: a value read by early code has to be declared early.
const RECORD_FIELD_MAX = 512;
// The CRM's name key must fit this bound whole (round 1a contract §12.1.1). If the two ever part, a legal create
// could again store a cut key and switch the CRM off at the next restart, so the server refuses to boot.
if (CRM_KEY_MAX !== RECORD_FIELD_MAX) {
  console.error(`[crm] CRM_KEY_MAX (${CRM_KEY_MAX}) differs from the store writer's RECORD_FIELD_MAX (${RECORD_FIELD_MAX}); refusing to boot.`);
  process.exit(1);
}
// ── R-14b / UID 1451 — THE FILE-WRITE BOUNDARY ──────────────────────────────────────────────────
//
// R-14 claimed neutralisation "at the sink" and shipped it at five writers of twelve. That is a longer
// list, not a sink, and the audit was right to call it one — `saveEngagements` was among the unguarded,
// and `engagements` carries `clientName`, which is user-supplied. The store most likely to receive
// hostile text was the one not covered.
//
// Every store write in this file now goes through here: it is the only place a *_PATH is written, so a
// writer added tomorrow is covered by using the same function rather than by anyone remembering a list.
// `docs/store-write-sites.mjs` asserts that invariant against the source, so "the only place" is checked
// rather than asserted.
//
// Returns TRUE on a confirmed write and FALSE on failure, because two callers already reported that and
// a boundary that swallowed it would silently regress them.
function writeStoreFile(storePath, value, { trailingNewline = false, atomic = false } = {}) {
  neutraliseStoreTree(value);
  const tempPath = atomic
    ? path.join(path.dirname(storePath), `.${path.basename(storePath)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`)
    : null;
  try {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    const serialized = JSON.stringify(value, null, 2) + (trailingNewline ? "\n" : "");
    fs.writeFileSync(tempPath || storePath, serialized);
    if (tempPath) fs.renameSync(tempPath, storePath);
    return true;
  } catch (err) {
    if (tempPath) { try { fs.rmSync(tempPath, { force: true }); } catch (_) { /* best effort */ } }
    console.error(`Failed to save ${path.basename(storePath)}:`, err.message);
    return false;
  }
}
function neutraliseStoreString(s) {
  return boundCodePoints(denyRecordControls(s), RECORD_FIELD_MAX);
}
function neutraliseStoreTree(value, depth = 0) {
  if (R14_DISABLED === "neutralise") return value;
  if (depth > 12) return value;                       // bounded: a pathological store cannot spin this
  if (typeof value === "string") return neutraliseStoreString(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) value[i] = neutraliseStoreTree(value[i], depth + 1);
    return value;
  }
  if (value && typeof value === "object") {
    for (const k of Object.keys(value)) {
      const clean = neutraliseStoreString(k);
      const v = neutraliseStoreTree(value[k], depth + 1);
      if (clean === k) { value[k] = v; continue; }
      delete value[k];
      if (!Object.prototype.hasOwnProperty.call(value, clean)) value[clean] = v;
    }
    return value;
  }
  return value;
}

// THE HEADER'S OWN ENCODING (AUD-R6-F-9). The old inventory listed "the Content-Disposition filename" as
// the uncovered sink, which named a CONSUMER rather than the sink: the sink is `ir.attachment.name`, and
// the portal listing and the staff listing are its other consumers. The record is now neutralised at
// executeOdoo like every other field. This is a separate obligation, because a header has a grammar the
// record does not: the quoted-string form cannot carry CR, LF, NUL, a quote or a backslash, and it
// cannot carry non-ASCII at all. So the ASCII form is made safe by construction and the real name rides
// in `filename*` per RFC 5987, with the control denial applied first so a record written before this
// commit cannot put a bidi override into a downloader's filename.
function contentDispositionAttachment(rawName) {
  const name = denyRecordControls(String(rawName || "file")).replace(/\s+/g, " ").trim() || "file";
  const ascii = (name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_").trim() || "file").slice(0, 180);
  const utf8 = encodeURIComponent(Array.from(name).slice(0, 180).join("")).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

// Bound by CODE POINT, never by UTF-16 code unit. String.prototype.slice cuts between the two halves of
// a surrogate pair and puts a lone surrogate on the wire (AUD-R1-F-9); an emoji in a filename was enough.
function boundCodePoints(raw, max) {
  const cps = Array.from(String(raw ?? ""));
  return cps.length <= max ? cps.join("") : cps.slice(0, max - 1).join("") + "…";
}

// ── R-8b: TWO KEYS, DELIBERATELY DIFFERENT ────────────────────────────────────────────────────────
//
// A partner LOOKUP and a tenancy AMBIGUITY CHECK ask different questions, and giving them the same
// key is what lets a fragmented tenant through.
//
//   partnerNameStoredForm  "what will this string BE once stored?"  — used to look a row up.
//   companyAmbiguityKey    "do these two stored rows denote the same client?" — used to refuse a bind.
//
// The lookup must equal the store's own transform, or a name that normalises onto an existing row
// fails to find it and the create branch mints a duplicate (the R-8 normaliser class). So it mirrors
// neutraliseRecordValue for a non-prose, non-opaque field EXACTLY — including the 512 code-point
// bound, which is reachable because client-contacts has no ingress length cap on name/companyName.
function partnerNameStoredForm(raw) {
  return boundCodePoints(denyRecordControls(raw), RECORD_FIELD_MAX);
}

// The ambiguity key is DELIBERATELY MORE AGGRESSIVE than the lookup, and the asymmetry is the design.
//
// NBSP (U+00A0) is `Zs`, outside RECORD_DENIED, so the store keeps it and the lookup correctly treats
// "Vertex Labs" and "Vertex Labs" as different strings — they ARE different strings. But a human
// looking at those two rows says they are one client, and if both exist as `is_company` partners then
// a bind can land on either and the tenant fragments. So the gate folds harder: control and format
// characters removed, ALL whitespace classes collapsed to one space, trimmed, case-folded.
//
// FAILURE DIRECTION, chosen on purpose: a false ambiguity costs one refusal and a human glance. A
// missed ambiguity costs a silently split tenant that surfaces when a client says half their work is
// missing. Over-detect.
//
// No human-maintained list is involved — the folds are Unicode general categories, so a character
// nobody has thought of yet is classified by its properties rather than by whether someone remembered
// to add it. `toLowerCase` then `toUpperCase` is a cheap case fold that handles the pairs a single
// direction misses (e.g. ß/SS folds one way only).
function companyAmbiguityKey(raw) {
  const s = String(raw ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")     // controls and format characters carry no visual difference
    .replace(/[\p{Z}\s]+/gu, " ")        // every whitespace class, including Zs, collapses to one space
    .trim();
  return s.toLowerCase().toUpperCase().toLowerCase();
}

// How many `is_company` rows the gate will fold before it gives up. Hitting this is NOT "no ambiguity
// found" — it means the question was not fully asked, which is reported as unavailable so the caller
// refuses. See clientCompanyAmbiguity.
const AMBIGUITY_SCAN_LIMIT = 2000;

// Does this company id denote one client, or more than one row that a human would call the same client?
//
// Returns { ok:true, ambiguous:false } | { ok:true, ambiguous:true, ids, name } | { ok:false, reason }
//
// `ok:false` means THE QUESTION COULD NOT BE ANSWERED — Odoo unreachable, the row missing, or more
// company rows than the scan bound. Every caller must treat that as a refusal, never as a pass.
// It NEVER picks a survivor: which of two rows is canonical is a merge decision with data
// consequences, and choosing silently is the original defect wearing a different face.
async function clientCompanyAmbiguity(id) {
  const target = Number(id);
  if (!Number.isFinite(target)) return { ok: false, reason: "invalid id" };
  const rows = await executeOdoo("res.partner", "search_read", [[["is_company", "=", true]]],
    { fields: ["id", "name"], limit: AMBIGUITY_SCAN_LIMIT });
  if (!Array.isArray(rows)) return { ok: false, reason: "unreadable company list" };
  if (rows.length >= AMBIGUITY_SCAN_LIMIT) return { ok: false, reason: "company list exceeds the scan bound" };
  const self = rows.find((r) => Number(r.id) === target);
  if (!self) return { ok: false, reason: "company not present in the company list" };
  const key = companyAmbiguityKey(self.name);
  if (!key) return { ok: false, reason: "company name is empty after normalisation" };
  const collisions = rows.filter((r) => companyAmbiguityKey(r.name) === key).map((r) => Number(r.id)).sort((a, b) => a - b);
  return collisions.length > 1
    ? { ok: true, ambiguous: true, ids: collisions, name: self.name }
    : { ok: true, ambiguous: false };
}

// Find an existing `is_company` partner whose STORED name equals what this raw name would be stored as.
// Returns an id, or null when there is no match.
//
// `=ilike` is Odoo's case-insensitive EXACT match (not substring) — certified against the live server,
// 57/57 — so a case-only variant resolves to the existing row instead of minting a second one. `%` and
// `_` are wildcards inside the pattern and are escaped; every returned row is then re-checked in JS, so
// nothing that merely pattern-matches can resolve.
//
// It returns the LOWEST id when several rows match, and that is NOT the auto-pick the consumer gate
// forbids: this is a producer deciding which existing row to ATTACH A CONTACT TO, not a decision about
// which row is a tenancy key. A bind through this id still meets the gate in verifyClientCompanyId and
// is refused there. Returning the lowest id makes repeats deterministic rather than minting yet another
// duplicate on every call.
async function findCompanyByStoredName(rawName) {
  const key = partnerNameStoredForm(String(rawName || "").trim());
  if (!key) return null;
  const norm = (v) => String(v || "").trim().toLowerCase();
  const pattern = key.replace(/([\\%_])/g, "\\$1");
  const rows = await executeOdoo("res.partner", "search_read", [[["is_company", "=", true], ["name", "=ilike", pattern]]],
    { fields: ["id", "name"], limit: 50 });
  const exact = (Array.isArray(rows) ? rows : []).filter((r) => norm(r.name) === norm(key));
  if (!exact.length) return null;
  return exact.reduce((lowest, r) => (Number(r.id) < Number(lowest.id) ? r : lowest)).id;
}

// ── R-8c: THE ONLY FUNCTION THAT MAY ASSIGN account.clientId ──────────────────────────────────────
//
// R-8b closed the tenancy class "at the consumer" — but the consumer was itself an ENUMERATED LIST of
// routes, each calling verifyClientCompanyId on its own initiative. Every one of them was gated, and
// that is exactly the property that does not survive: the next route added is gated only if whoever
// writes it remembers. A gate on the routes that write a field is a list of routes; a gate on the write
// itself is a property.
//
// So the assignment lives HERE, once, and every caller goes through it. Two things enforce that rather
// than merely encouraging it:
//
//   1. `docs/clientid-write-sites.mjs` enumerates assignments FROM THE FIELD OUTWARD across the repo
//      and fails if any server-side `clientId` write sits outside this function. It does not read a
//      list of routes, so a route nobody has thought of is found by the same sweep as the known ones.
//   2. The check runs BEFORE the assignment and the assignment is the last statement, so a caller
//      cannot obtain a bound account without the gate having passed.
//
// WHAT THIS STILL DOES NOT PREVENT, stated plainly rather than promised away: JavaScript has no
// private fields on a plain object, so `account.clientId = x` remains syntactically possible anywhere.
// The sweep is what makes that loud, not the language. Making it structurally impossible would mean
// giving accounts a class with a private field and routing persistence through it — a real refactor of
// every account read and write, not a change to this function.
async function bindClientCompany(account, rawClientId) {
  const check = await verifyClientCompanyId(rawClientId);
  if (!check.ok) return { ok: false, reason: check.reason };
  account.clientId = check.value;
  return { ok: true, value: check.value };
}

// The operator-facing sentence. Names both ids and says what to do, so someone reading it in a toast
// knows the next step without opening the code.
function ambiguousCompanyError(ids) {
  return `More than one client company record matches this name (ids ${ids.join(" and ")}). `
    + `Two records that denote one client cannot be used as a tenancy key — merge or rename the duplicate in Odoo, then bind the account.`;
}

// NEITHER SINK ESCAPES. That is the correction (AUD-R4-B-2), and it is the same invariant the previous
// pass applied to the ledger and then broke at the chatter sink in the same diff: escaping belongs at the
// point of RENDERING, in the encoding of the surface doing the rendering — never at the point of storage,
// because a stored value has more than one consumer and they do not agree.
//
// The previous pass escaped chatter bodies "because Odoo renders HTML and is a consumer we do not
// control". The premise was right and the conclusion was wrong: THIS APPLICATION IS ALSO A CONSUMER, and
// it does not decode. A client who typed "R&D costs, VAT < 5%" was shown "R&amp;D costs, VAT &lt; 5%" in
// their own portal, permanently. Text already containing an entity was double-escaped in a SINGLE pass.
// A consumer we do not control is a reason to encode FOR THAT CONSUMER at its own boundary; it is never a
// licence to corrupt the consumers we do control. Our read path strips tags and React escapes on output,
// so our surfaces are safe without it.
//
// OPEN ASSUMPTION, stated rather than asserted: this leaves markup in the body Odoo stores, on the
// expectation that Odoo sanitises its own `mail.message.body` on render. That is NOT verified here — no
// live host is contacted by this codebase's tests — and it is logged as an operator check rather than
// claimed as fact. What IS verified is that no surface this application renders is affected.
//
// Both functions are IDEMPOTENT: every operation is a removal or a collapse, so a value that passes
// through twice is unchanged. That property is load-bearing — a sink cannot promise it is single-pass on
// every path that will ever exist.

// SINK 1 — the ledger. Single line BY CONSTRUCTION, because a record whose entries can contain the entry
// separator can be forged by its own content.
function neutraliseForLedger(raw, max = LEDGER_MESSAGE_MAX) {
  const s = denyRecordControls(raw).replace(/\s+/g, " ").trim();
  return boundCodePoints(s, max);
}

// SINK 2 — an Odoo chatter body. Newlines are PRESERVED: a chatter note is not a single-line record, and
// flattening a client's multi-line update would be the over-tightening this codebase keeps producing.
// Bounded, because an unbounded permanent record is a growth channel (AUD-R4-F-2) — generously, so that a
// long legitimate update is never truncated.
function neutraliseForChatter(raw) {
  const s = denyRecordControls(String(raw ?? "").replace(/\r\n?/g, "\n"), { keepNewlines: true })
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return boundCodePoints(s, CHATTER_BODY_MAX);
}

// Ingress bound for the two free-text reasons. Structure only — the sinks do the neutralising, and doing
// it twice is how the double-escape defect arises.
function sanitizeFreeNote(raw) {
  return boundCodePoints(denyRecordControls(raw).replace(/\s+/g, " ").trim(), FREE_NOTE_MAX);
}

// AN INGRESS BOUND THAT REFUSES, RATHER THAN A SINK BOUND THAT CUTS (AUD-R6-F-14).
//
// Every sink in this file bounds what it stores. Where the ingress is unbounded, the difference between
// the two is paid by the author, silently and at rest: 12 000 code points submitted, 10 000 stored, a
// trailing ellipsis, HTTP 200 and no diagnostic. A bound and its ingress must be related by DERIVATION —
// either the sink is at least as large as anything the ingress admits, or the ingress refuses what the
// sink would cut. This is the second form, for the fields whose sink bound cannot simply be raised
// because an unbounded permanent record is a growth channel (AUD-R4-F-2).
//
// The message names the remedy in the units the predicate that judges the retry actually counts — code
// points, not UTF-16 units — so performing the remedy through the surface the reader has flips it.
function rejectOversizeText(res, value, max, what) {
  const n = Array.from(String(value ?? "")).length;
  if (n <= max) return false;
  res.status(400).json({ error: `${what} is ${n} characters long; the limit is ${max}. Remove ${n - max} and save again.` });
  return true;
}

// `facts` is the portion of the record the SYSTEM asserts — who was cleared, what authority input was
// destroyed, which baseline went with it. It is a separate field with its own budget, because the delta
// audit (AUD-R1-B-3) found that putting it in the message BEHIND a caller-supplied reason let the actor
// suppress it: FREE_NOTE_MAX allowed the reason 500 characters inside a message truncated at 300, so a
// 400-character reason produced a ledger line byte-shaped exactly like "there was no approval to clear"
// while the approval had in fact been cleared and the sign-off reversed. A 200 response, no warning.
//
// The invariant: structured audit facts never share a truncation budget with caller-supplied free text,
// and are never positioned after it. A record whose destruction is controlled by its subject is not a
// record.
function appendAudit(req, category, message, facts = null) {
  const b = (req && req.body) || {};
  // R-1 invariant 3 — THE SESSION WINS. The actor used to be read from the body or an `x-actor-name`
  // header, falling back to "System", so an authenticated caller's own deletions were attributed to
  // nobody: the ledger recorded `actor:"System"` for a document removal, which defeats the one property
  // an audit trail exists to provide. The account on the session is the only thing the caller cannot
  // choose, so it is preferred over every self-declared field; the body fields remain only as a fallback
  // for the genuinely unauthenticated paths (invite acceptance), and "System" now means exactly that.
  const sessionActor = String(req?.account?.name || "").trim();
  const actor = String(sessionActor || b.actorName || b.approverName || b.submittedBy || b.invitedBy || (req && req.headers && req.headers["x-actor-name"]) || "System").slice(0, 80);
  // WHO wrote this, as an identity the writer cannot choose. `actor` is a DISPLAY NAME, and a display
  // name is writable: PUT /accounts/:id lets any manageMembers holder set it, with no rank check, no
  // audit entry and no sign-out. The audit route's own-events fallback used to match on that name, so an
  // account could rename itself to the Administrator's name and read the Administrator's entries — the
  // one route around Settings being Administrator-only. The filter now matches on this id instead.
  // Absent (null) for the genuinely unauthenticated paths — invite completion, reset completion — which
  // means those entries belong to nobody's own-events, which is the safe direction.
  const actorAccountId = Number.isInteger(req?.account?.id) ? req.account.id : null;
  // Neutralised HERE, at the sink, not at the 34 call sites — see the sink block above.
  const entry = { id: ++auditSeq, ts: new Date().toISOString(), actor, actorAccountId, category, message: neutraliseForLedger(message) };
  if (facts && typeof facts === "object") {
    // Bounded independently, so no length of caller text can consume this budget.
    entry.facts = JSON.parse(JSON.stringify(facts, (_k, v) => (typeof v === "string" ? neutraliseForLedger(v, LEDGER_FACTS_MAX) : v)));
  }
  auditLog.push(entry);
  if (auditLog.length > 2000) auditLog = auditLog.slice(-2000); // cap growth — keep the most recent 2000 events
  // AUD-R6-F-15. Whether the record reached the disk is carried ON the entry, non-enumerably so it is
  // invisible to JSON.stringify and cannot change the stored shape. A caller that claims a record is
  // inseparable from a destruction has to be able to ASK, and until now there was nothing to ask.
  Object.defineProperty(entry, "durable", { value: saveAuditLog(), enumerable: false });
  return entry;
}
// Undo an in-memory append whose write did not land, so the process does not go on serving a record of
// something the caller then declined to do. Restart would drop it anyway; this makes the two agree now.
function retractAudit(entry) {
  const i = auditLog.indexOf(entry);
  if (i >= 0) { auditLog.splice(i, 1); auditSeq = Math.max(0, auditSeq - 1); }
}

const projectKanbanStages = ["Data Collection", "Bookkeeping", "Reporting", "First Review", "Second Review"];
// Each task is { name, requires: "message" | "document" | "either" } — the requirement gates
// task completion (Workstream B) and is badged (💬 / 📎 / 💬📎) on the task name in Odoo + dashboard.
// message → a work-update note is required; document → a file is required; either → one of the two satisfies it.
// These templates are the single source of truth for every delivery project's task list: the shared
// project creator resolves an engagement's service to its template here (resolvedProjectTemplate).
const REQ_DOC = "document";
const REQ_MSG = "message";
const REQ_EITHER = "either";
const REQ_TYPES = [REQ_DOC, REQ_MSG, REQ_EITHER];
const d = (name) => ({ name, requires: REQ_DOC });
const m = (name) => ({ name, requires: REQ_MSG });
const e = (name) => ({ name, requires: REQ_EITHER });

const BUILTIN_TEMPLATES = [
  {
    // Real Kozman VAT Return process (from Kozman/Services/VAT Return.docx, 2026-07) — first of the new client-process templates.
    // Numbered headings → stages; bullet points → tasks. 💬 = a note completes the step, 📎 = a document does.
    name: "VAT Return",
    stages: {
      "Data & Documents Collection": [m("Send requirements to the client by email"), d("Collect Sales e-invoices"), d("Collect Purchases & Expense e-invoices"), d("Collect contracts (if any)"), d("Collect imported service invoices (if any)")],
      "VAT Preparation": [d("Prepare VAT Return"), d("Prepare draft VAT Return"), m("Send notes to the client by email (if any)")],
      "Review Stage": [m("Review VAT Return"), m("Internal review of draft VAT Return"), m("Receive confirmation mail / comments")],
      "Submission Stage": [d("Submit VAT Return on the portal"), m("Send tax payment details to the client")],
      Finalization: [d("Finalized VAT Return"), d("Send VAT on the portal"), d("Tax payment confirmation")],
      Closure: [m("Close VAT on the portal"), d("Save and file on shared folder"), m("Send proof of submission to the client")]
    }
  }
];

const REQUIREMENT_BADGE = { document: "📎", message: "💬", either: "💬📎" };

// Service templates are seeded ONCE from BUILTIN_TEMPLATES, then fully data-driven: create / edit / archive / delete
// all persist to data/service-templates.json. `projectTemplates` stays the in-memory working array everything reads.
const SERVICE_TEMPLATES_PATH = path.join(DATA_DIR, "service-templates.json");
const LEGACY_SERVICES_PATH = path.join(DATA_DIR, "custom-services.json");
function saveServiceTemplates(list) {
  const data = list || projectTemplates;
  // Reports the outcome (TRUE written / FALSE failed), mirroring saveAccounts. A migration that persists
  // through this must be able to SEE a swallowed write — otherwise runStoreMigrationOnce records a
  // one-shot whose write never landed and the ledger then skips it forever, silently.
  // Round 1b (Q89): ATOMIC, and the real outcome. A write that failed half-way used to leave a truncated file
  // behind, which the next boot reseeds from the built-ins, giving VAT Return a NEW id and orphaning every
  // opportunity that linked the old one. writeStoreFile also never throws, so the old `return true` reported
  // success for a failed write (the Phase 0 finding); its own return value is the outcome.
  return writeStoreFile(SERVICE_TEMPLATES_PATH, data, { atomic: true });
}
// The four Settings routes that change a service template (create, edit, archive, delete) change the in-memory
// list first, then write it. They used to ignore the write's outcome and answer success, so a template could look
// saved and vanish at the next restart (the operator's early fix, 22 Sep). Now a failed write puts the in-memory
// list back and answers 500, so the screen shows the failure and nothing was changed.
function serviceTemplatesSaveFailed(res, restore) {
  if (saveServiceTemplates()) return false;
  restore();
  res.status(500).json({ code: "SAVE_FAILED", error: "The service template could not be saved. Nothing was changed; try again." });
  return true;
}
function loadServiceTemplates() {
  try {
    if (fs.existsSync(SERVICE_TEMPLATES_PATH)) {
      const raw = JSON.parse(fs.readFileSync(SERVICE_TEMPLATES_PATH, "utf8"));
      if (Array.isArray(raw) && raw.length) return raw;
    }
  } catch (err) { console.error("Failed to load service templates:", err.message); }
  // First run: seed from the built-in real templates (all active) + migrate any legacy custom services.
  const seed = BUILTIN_TEMPLATES.map((t) => ({ ...t, builtin: true, archived: false }));
  try {
    if (fs.existsSync(LEGACY_SERVICES_PATH)) {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_SERVICES_PATH, "utf8")) || [];
      legacy.forEach((s) => { if (s && s.name && !seed.some((t) => t.name === s.name)) seed.push({ ...s, builtin: false, archived: false }); });
    }
  } catch (err) { console.error("Failed to migrate legacy custom services:", err.message); }
  saveServiceTemplates(seed);
  return seed;
}
let projectTemplates = loadServiceTemplates();

// T10/T5: email (SMTP) config used to send invites — credentials entered from admin Settings.
const EMAIL_CONFIG_PATH = path.join(DATA_DIR, "email-config.json");
let emailConfig = { host: "", port: 587, secure: false, user: "", pass: "", fromName: "Kozman & Co.", fromEmail: "kozman@faroukkozman.net" };
try { if (fs.existsSync(EMAIL_CONFIG_PATH)) emailConfig = { ...emailConfig, ...(JSON.parse(fs.readFileSync(EMAIL_CONFIG_PATH, "utf8")) || {}) }; } catch (err) { console.error("Failed to load email config:", err.message); }
function saveEmailConfig() {
  try { writeStoreFile(EMAIL_CONFIG_PATH, emailConfig); }
  catch (err) { console.error("Failed to save email config:", err.message); }
}

// ── Project MANAGER, persisted separately from the project OWNER ─────────────────────────────────
// project.project.user_id carries the OWNER. It used to carry the manager too: ensureEngagementProject
// stamps it from eng.managerId at creation, and then PATCH /projects/:id/owner overwrites it the first
// time a manager does what the delivery model prescribes — assign an owner on Onboarding. One column,
// two concepts, and the act the model requires is what destroys the first of them. This store is the
// manager's own home so that assigning an owner no longer erases it.
//
// WHY A SIDECAR AND NOT AN ODOO FIELD. searchReadOdoo intersects requested fields with fields_get and
// SILENTLY DROPS anything the instance does not have (`fields.filter((f) => availableFields[f])`). A
// custom Odoo field missing on some instance would therefore read as "no manager" with no error at all
// — a fail-silent authority input, which is the exact shape this codebase keeps removing. There is also
// no precedent here for creating Odoo schema: the two x_ fields this file touches are read defensively
// and never created.
//
// WHY NOT JUST READ eng.managerId. It is the right SEED but the wrong home: DELETE /engagements/:id
// removes the engagement and deliberately keeps the Odoo project ("Odoo project kept" in its own audit
// line), so a derived lookup would silently strip the manager from a live project and leave no trace of
// why. A separate store survives that.
//
// NOT WIRED INTO AUTHORITY. Stage 2 still derives "manager" from owned projects. This stage adds the
// field and the backfill only; pointing callerAuthorityScope at it changes who may edit what and needs
// its own both-directions verification.
const PROJECT_MANAGERS_PATH = path.join(DATA_DIR, "project-managers.json");
let projectManagers = {}; // { [projectId: string]: managerUserId:number }
try {
  if (fs.existsSync(PROJECT_MANAGERS_PATH)) {
    const raw = JSON.parse(fs.readFileSync(PROJECT_MANAGERS_PATH, "utf8"));
    if (raw && typeof raw === "object" && !Array.isArray(raw)) projectManagers = raw;
  }
} catch (err) { console.error("Failed to load project managers:", err.message); }
// Reports the outcome: TRUE on a confirmed write, FALSE on failure — runStoreMigrationOnce records the
// one-shot ledger entry only when persist() did not return false, and a store that swallowed its write
// error once let a migration be marked done while nothing landed (see saveAccounts below).
function saveProjectManagers() {
  try {
    return writeStoreFile(PROJECT_MANAGERS_PATH, projectManagers, { trailingNewline: true });
  } catch (err) {
    console.error("Failed to save project managers:", err.message);
    return false;
  }
}
const projectManagerId = (projectId) => {
  const v = Number(projectManagers[String(projectId)]);
  return Number.isFinite(v) && v ? v : null;
};

// ── T1.4b — portal PHASE per Odoo task stage ───────────────────────────────────────────────────────
// A stage is either the CLIENT's step ("collection") or the firm's own work ("internal"). The phase is
// DECLARED on the service template and PINNED here against the Odoo stage id at creation time.
//
// Why a pin and not a table of ids: project.task.type rows are PER-PROJECT. "Data & Documents
// Collection" is id 673 in one project, 667 in the next, 661 in the next — so no table of literal ids
// can be authored up front, and any such table is stale the moment a project is created. Pinning at
// creation time, from a template key the code itself supplied, is the only way to classify a stage
// without matching an externally-supplied string.
//
// Pinning by ID also kills a live failure mode: renaming a stage in Odoo can no longer silently
// re-categorise it, because the pin — not the name — is what is consulted afterwards.
//
// An absent pin is UNRESOLVED. Every consumer must treat unresolved as internal (fail closed): a stage
// we cannot classify must never be exposed to a client.
const PORTAL_PHASES = ["collection", "internal"];
const STAGE_PHASES_PATH = path.join(DATA_DIR, "stage-phases.json");
let stagePhases = {}; // stageId -> { phase, source, stageName, projectId, at }
try { if (fs.existsSync(STAGE_PHASES_PATH)) stagePhases = JSON.parse(fs.readFileSync(STAGE_PHASES_PATH, "utf8")); }
catch (err) { console.error("Failed to load stage phases:", err.message); }
if (!stagePhases || typeof stagePhases !== "object" || Array.isArray(stagePhases)) stagePhases = {};
function saveStagePhases() {
  try {
    return writeStoreFile(STAGE_PHASES_PATH, stagePhases, { trailingNewline: true });
  } catch (err) {
    console.error("Failed to save stage phases:", err.message);
    return false;
  }
}
// Precedence, so a later resolution can never downgrade a stronger one: an operator's manual row beats
// a template declaration, which beats a one-off name resolution.
const PHASE_SOURCE_RANK = { name: 1, template: 2, manual: 3 };
function pinStagePhase(stageId, phase, source, stageName, projectId) {
  const id = Number(stageId);
  // A null/unknown phase is a deliberate no-op, so callers can pass an undeclared stage without a branch.
  if (!Number.isFinite(id) || id <= 0 || !PORTAL_PHASES.includes(phase)) return false;
  const prev = stagePhases[String(id)];
  if (prev && (PHASE_SOURCE_RANK[prev.source] || 0) > (PHASE_SOURCE_RANK[source] || 0)) return false;
  // Re-pinning the same fact is a NO-OP. Two reasons, both found by the remediation harness:
  //  · it preserves healing PROVENANCE — a later read used to rewrite the whole record and silently wipe
  //    `healedFrom`/`healedAt`, which is exactly the forensic trail R-1b exists to leave behind;
  //  · it stops a client GET writing to disk on every read of an already-pinned stage (UID 1248). The
  //    write now happens only when something genuinely changed.
  if (prev && prev.phase === phase && prev.stageName === String(stageName || "")) return true;
  // PROVENANCE — recorded HERE, not only in stagePhaseOf. Overwriting an existing pin with a DIFFERENT
  // phase IS a healing, whichever path noticed: after the /data precedence was unified to resolve the
  // live name first, stagePhaseOf stopped being consulted on that path, so a poisoned pin was silently
  // overwritten and the healedFrom trail R-1b exists to leave was lost. Correct value either way — but
  // "the pin was wrong and we fixed it" is the fact worth keeping, so it is captured at the write.
  const healing = prev && prev.phase && prev.phase !== phase
    ? { healedFrom: prev.phase, healedAt: new Date().toISOString() }
    : (prev && prev.healedFrom ? { healedFrom: prev.healedFrom, healedAt: prev.healedAt } : {});
  stagePhases[String(id)] = {
    phase, source: PHASE_SOURCE_RANK[source] ? source : "name",
    stageName: String(stageName || ""), projectId: Number(projectId) || null, at: new Date().toISOString(),
    ...healing,
  };
  return saveStagePhases();
}
// T1.6-a audit fix — the fields a CLIENT may receive, per row type. Allowlists, so a field added to a
// normalizer later is withheld until somebody decides it is safe, rather than shipped by default.
//
// The first cut applied this to PROJECTS only, which was the instance and not the class: the client
// branch of /data returns FOUR populated arrays, and the re-audit found the other three still shipping
// the firm's internals. Every one of them is now built the same way, from one picker, so "which row
// types are trimmed" is a single visible list rather than a thing to remember at each call site.
const rowPicker = (fields) => (row) => Object.fromEntries(fields.filter((f) => f in row).map((f) => [f, row[f]]));

// EXCLUDED: description (internal free text), user/userId/managerId (which of the firm's staff is on the
// engagement), taskCount (counts the tasks the category trim just removed — a work-volume oracle for
// withheld work) and companyId (unused by the portal). `stage` is excluded too: fetchOdooProjects never
// requests stage_id, so normalizeOdooProject always sets it to "" — an allowlist entry that can only ever
// carry an empty string is noise that implies a guarantee it does not make.
const CLIENT_PROJECT_FIELDS = ["id", "name", "partner", "partnerId", "dateStart", "dateEnd", "active", "allowMilestones", "color"];
// EXCLUDED: description (the firm's internal notes on the job — "escalate to partner if late"),
// allocatedHours (hours BOOKED to the client's job: commercially sensitive at an accounting firm),
// assignees (which staff are on it), partner/partnerId (ownership is decided by the PROJECT — shipping
// the task's own partner would hand a client a row naming a DIFFERENT company, the residue of exactly
// the disagreement T1.6-a2 removed), and the workflow plumbing nothing client-side reads: priority,
// parentId, childIds, tagIds, isRecurring, recurrenceId, frequency, lastCompletedDate, createdDate,
// color, companyId. Derived independently from what the browser touches: PortalView reads
// {id,name,stage,deadline,phase,done,milestone}; projectsWithTasks adds {project,projectId,state};
// closingMatrix adds {milestoneId}; the portal timeline orders stages by task id, so `stageId` rides
// along for the phase model.
const CLIENT_TASK_FIELDS = ["id", "name", "project", "projectId", "stage", "stageId", "state", "deadline", "phase", "done", "milestone", "milestoneId", "awaitingConfirmation"];
// EXCLUDED: taskIds, which RE-OPENS on the milestone row the exact oracle the project allowlist closed.
// A milestone enumerates its tasks verbatim, so a progress-only client — who is not sent the collection
// tasks — would still receive their ids, and their count, straight off the milestone. Also `project`
// (the name), since closingMatrix keys on projectId.
const CLIENT_MILESTONE_FIELDS = ["id", "name", "projectId", "deadline", "isReached", "reachedDate", "sequence"];
// GET /engagements. publicEngagement spreads the WHOLE stored record, so a progress-granted client was
// receiving `managerId` — the same "which of our staff is on this" disclosure excluded from project rows,
// one endpoint over — plus `leadId` (the internal CRM lead id), `generatedPeriods` and `lastRun` (the
// scheduler's bookkeeping) and `closingOffsetDays` (an internal SLA setting). Derived from what the
// browser reads: closingMatrix uses {periods,projectId,status,type,companyId,clientName} and PortalView
// renders {id,service,periods,cells}; `termEnd` rides along because publicEngagement computes it.
const CLIENT_ENGAGEMENT_FIELDS = ["id", "clientName", "service", "type", "status", "projectId", "companyId", "periods", "termEnd"];
const clientProjectRow = rowPicker(CLIENT_PROJECT_FIELDS);
const clientEngagementRow = rowPicker(CLIENT_ENGAGEMENT_FIELDS);
const clientTaskRow = rowPicker(CLIENT_TASK_FIELDS);
const clientMilestoneRow = rowPicker(CLIENT_MILESTONE_FIELDS);

// The phase of a task we have already read. Takes the record rather than an id so callers reuse the read
// they already made — and so the stage's NAME is available, which is what the phase is derived from.
function taskStagePhaseFrom(task) {
  const sid = Array.isArray(task?.stage_id) ? Number(task.stage_id[0]) : null;
  if (!Number.isFinite(sid) || sid <= 0) return null;
  const nm = Array.isArray(task.stage_id) ? task.stage_id[1] : "";
  // Derive from the TEMPLATE first, using the name we were just handed; the pin is only consulted when
  // the caller has no name to resolve from (see stagePhaseOf).
  const resolved = resolveStagePhaseByName(nm) || stagePhaseOf(sid);
  if (resolved) pinStagePhase(sid, resolved, "name", nm, Array.isArray(task?.project_id) ? task.project_id[0] : null);
  return resolved;
}
// AUD-T1-01 (R-1b) — A PIN IS A CACHE, NEVER AN AUTHORITY.
//
// The pin used to BE the answer: whatever `phase` was written on it was returned, and
// `taskStagePhaseFrom` re-resolved only when no pin existed. So a phase pinned while a template was
// poisoned SURVIVED the operator correcting that template — a fresh boot and a client read still served
// the internal task. Correcting the source of truth did not heal the derived value, which is the sharper
// half of AUD-T1-01: remediation that only fixes the template leaves every poisoned pin in force.
//
// Now the template is re-consulted on EVERY read, via the stage NAME the pin remembers:
//   · template declares a phase for that name  ⇒ that phase wins, and a disagreeing pin is healed;
//   · template declares nothing, or live templates disagree  ⇒ NOT authoritative ⇒ null ⇒ the caller
//     fails closed to "internal".
// So the pin's job is remembering which NAME a per-project stage id had (Odoo's ids are per-project);
// the template alone decides what that name means. A poisoned pin cannot outlive the correction, and
// nothing needs to be reset by hand for the value served to become right.
//
// This is safe to consult everywhere because every pin is template-derived already: `manual` exists in
// PHASE_SOURCE_RANK but nothing writes it (verified), so there is no operator override to preserve.
function stagePhaseOf(stageId) {
  const key = String(Number(stageId));
  const rec = stagePhases[key];
  if (!rec) return null;
  const declared = resolveStagePhaseByName(rec.stageName);
  if (!declared) return null; // undeclared, or templates disagree ⇒ fail closed
  if (declared !== rec.phase) {
    // Heal, and say so. A disagreement means the template changed (or a pin was written against a
    // poisoned one); it is bounded — once healed, subsequent reads agree and no further write happens.
    console.warn(`[phase] stage ${key} ("${rec.stageName}") was pinned "${rec.phase}" but its template now declares "${declared}" — healing the pin to the template.`);
    stagePhases[key] = { ...rec, phase: declared, healedFrom: rec.phase, healedAt: new Date().toISOString() };
    saveStagePhases();
  }
  return declared;
}
// The DECLARATION on a template: stage KEY -> phase. Undeclared returns null (never "collection"), so a
// template authored without phases fails closed rather than exposing its stages to the client.
function templateStagePhase(template, stageName) {
  const map = template && template.stagePhases;
  if (!map || typeof map !== "object" || Array.isArray(map)) return null;
  // R-11 R-1: keys are stored FOLDED, so the lookup folds too. A raw-cased lookup against a folded map
  // returns undefined, which reads as "undeclared" — and undeclared fails closed to internal, so a
  // missed fold here would empty the client's view exactly like the defect this ticket is about.
  const key = String(stageName || "").trim().toLowerCase();
  let v = map[key];
  if (v === undefined) {
    // A template stored before the fold may still carry a raw-cased key. Read it the same way the
    // resolver does rather than assuming the migration has run.
    for (const [k, val] of Object.entries(map)) {
      if (String(k).trim().toLowerCase() === key) { v = val; break; }
    }
  }
  return PORTAL_PHASES.includes(v) ? v : null;
}
// R-11 R-1 (UID 1304) — THE KEY IS FOLDED AT STORAGE, and a fold collision REFUSES.
//
// This trimmed but did not case-fold, while resolveStagePhaseByName trims AND folds. So
// `"Data Collection"` and `"data collection"` persisted as two distinct stored keys that normalise onto
// ONE name — and when they declared different phases the name became unresolvable, which is served as
// `internal`. Measured: one ordinary template creation took the collection set from four tasks to none,
// firm-wide, answering 200 with no warning.
//
// The fold happens HERE rather than by making the resolver more forgiving: the resolver is not where the
// ambiguity is created, and widening it would hide the collision instead of preventing it.
//
// A collision WITHIN one map is refused, never merged. Folding two keys that declare different phases
// into one slot would let the last one win — an auto-pick, the same failure removed from the tenancy key
// two rounds ago. The conflict detail is returned so the caller has something to tell the operator.
//
// Returns { ok, value, conflicts } rather than a bare map, so a refusal is a value the caller must
// handle rather than a null it can mistake for "no phases declared".
function sanitizeStagePhases(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: true, value: null, conflicts: [] };
  const out = {};
  const claimedBy = new Map();     // folded key -> the raw key that claimed it first
  const conflicts = [];
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || "").trim().toLowerCase();
    if (!key || !PORTAL_PHASES.includes(v)) continue;
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      if (out[key] !== v) conflicts.push({ name: key, declaredAs: [claimedBy.get(key), String(k)], phases: [out[key], v] });
      continue;                    // identical re-declaration is harmless; a differing one is refused below
    }
    claimedBy.set(key, String(k));
    out[key] = v;
  }
  if (conflicts.length) return { ok: false, value: null, conflicts };
  return { ok: true, value: Object.keys(out).length ? out : null, conflicts: [] };
}
// The operator-facing sentence for a fold collision. Names both spellings and the phases they claimed,
// so someone reading it in a toast knows which line of their own input to change.
function stagePhaseConflictError(conflicts, where = "this request") {
  const parts = (conflicts || []).map((c) =>
    `"${c.declaredAs[0]}" and "${c.declaredAs[1]}" are the same stage name but declare ${c.phases[0]} and ${c.phases[1]}`);
  return `Two stage declarations in ${where} differ only by capitalisation: ${parts.join("; ")}. `
    + `They would resolve to one stage name, so the phase would be ambiguous and every client would see nothing for it. `
    + `Use one spelling with one phase.`;
}
// WHY A NAME HAS NO PHASE MATTERS, and the old resolver could not say.
//
// resolveStagePhaseByName returns null for TWO different situations — nobody declared this name, and
// several live templates declare it differently — and both are served as `internal`. That conflation is
// what made UID 1304 silent: an operator creating a template that CONTRADICTS an existing one gets the
// same outcome as one who declared nothing, and no message distinguishes them.
//
// This returns the reason alongside the phase so a caller can refuse the contradiction while still
// allowing the ordinary undeclared case, which is a legitimate fail-closed state.
function resolveStagePhaseDetail(stageName, templates = projectTemplates) {
  const key = String(stageName || "").trim().toLowerCase();
  if (!key) return { phase: null, reason: "unknown", declaredBy: [] };
  const found = new Set();
  const declaredBy = [];
  for (const t of templates) {
    if (!t || t.archived) continue;
    const map = t.stagePhases;
    if (!map || typeof map !== "object" || Array.isArray(map)) continue;
    for (const [name, phase] of Object.entries(map)) {
      if (String(name).trim().toLowerCase() === key && PORTAL_PHASES.includes(phase)) {
        found.add(phase);
        declaredBy.push({ template: t.name, phase });
      }
    }
  }
  if (found.size === 1) return { phase: [...found][0], reason: "resolved", declaredBy };
  if (found.size > 1) return { phase: null, reason: "conflict", declaredBy };
  return { phase: null, reason: "unknown", declaredBy };
}
// ONE name hop, for stages that predate the pinning (and any stage not minted from a template). It is a
// set-membership test against the templates' DECLARED stage keys — not a regex — exact after
// normalisation. If two live templates disagree about that name it REFUSES rather than guessing, and the
// caller pins the result by id so a stage is resolved by name at most once, ever.
// `templates` is overridable so a caller can ask what the phase set WOULD be under a hypothetical
// template list — used by the archive gate to compare effect instead of guessing at it.
function resolveStagePhaseByName(stageName, templates = projectTemplates) {
  const key = String(stageName || "").trim().toLowerCase();
  if (!key) return null;
  const found = new Set();
  for (const t of templates) {
    if (!t || t.archived) continue;
    const map = t.stagePhases;
    if (!map || typeof map !== "object" || Array.isArray(map)) continue;
    for (const [name, phase] of Object.entries(map)) {
      if (String(name).trim().toLowerCase() === key && PORTAL_PHASES.includes(phase)) found.add(phase);
    }
  }
  return found.size === 1 ? [...found][0] : null; // 0 = unknown, >1 = templates disagree ⇒ refuse
}
// Does this edit change WHAT A CLIENT MAY SEE? Compares the resolved phase of every stage name mentioned
// by EITHER the current or the proposed template set.
//
// Two details make it right, and both were wrong in the first attempt:
//  · unresolved is normalised to "internal", because that is exactly how it is served — the /data branch
//    stamps `phase: resolved || "internal"`. Comparing raw declaration state instead refused a manager
//    archiving a template all of whose stages were already internal, where NOTHING a client sees changes.
//    Since the declare-stage-phases migration gives every template a map, that made Archive refuse for
//    every manager while the UI still showed them the button.
//  · the name set is the UNION of both sides, so a name that DISAPPEARS from the proposed set is still
//    compared. Keying on one side alone would have called a deletion "no change" whenever it emptied the
//    map, which is the shape of the DELETE bypass.
// R-11 R-1: this computed the exact set of stage names whose resolved phase changes, used it as a
// BOOLEAN, and discarded the detail. The information the operator needs to understand what their edit
// did to the client portal was already in hand and thrown away. It is returned now.
//
// Each row also carries WHY the new value is what it is, because "internal" arrived at by contradiction
// is a different event from "internal" because nobody declared the name — and only the first is a defect.
function phaseEffectDetail(nextTemplates) {
  const names = new Set();
  for (const list of [projectTemplates, nextTemplates]) {
    for (const t of list) {
      const map = t && t.stagePhases;
      if (map && typeof map === "object" && !Array.isArray(map)) {
        for (const k of Object.keys(map)) names.add(String(k).trim().toLowerCase());
      }
    }
  }
  const changes = [];
  for (const n of names) {
    const before = resolveStagePhaseDetail(n, projectTemplates);
    const after = resolveStagePhaseDetail(n, nextTemplates);
    const b = before.phase || "internal";
    const a = after.phase || "internal";
    if (b !== a) changes.push({ stage: n, from: b, to: a, reason: after.reason, declaredBy: after.declaredBy });
  }
  return changes;
}
function phaseEffectDiffers(nextTemplates) {
  return phaseEffectDetail(nextTemplates).length > 0;
}
// CONTRADICTIONS ARE DETECTED INDEPENDENTLY OF WHETHER THE RENDERED PHASE CHANGES.
//
// The first version of this gate filtered phaseEffectDetail for `reason === "conflict"`, which only ever
// inspects names whose SERVED value changed. Unresolved is normalised to "internal" — correctly, because
// that is how it is served — so introducing a contradiction on a name that was ALREADY internal produced
// no change to compare, and the write sailed through. Measured in the harness: a template declaring
// `fieldwork: collection` against an existing `fieldwork: internal` was allowed, because both sides
// render as "internal".
//
// The ambiguity is the defect, not the visible delta. A name that two live templates declare differently
// is unresolvable, and it stays unresolvable for every future reader — including one who later fixes the
// other template and cannot understand why the phase will not take.
//
// Pre-existing contradictions are NOT attributed to this write. A caller must be able to edit an
// unrelated template while a collision exists elsewhere, or the first collision freezes the whole
// surface — and that is how a correct gate gets removed.
function newStagePhaseContradictions(nextTemplates) {
  const names = new Set();
  for (const list of [projectTemplates, nextTemplates]) {
    for (const t of list) {
      const map = t && t.stagePhases;
      if (map && typeof map === "object" && !Array.isArray(map)) {
        for (const k of Object.keys(map)) names.add(String(k).trim().toLowerCase());
      }
    }
  }
  const out = [];
  for (const n of names) {
    const after = resolveStagePhaseDetail(n, nextTemplates);
    if (after.reason !== "conflict") continue;
    if (resolveStagePhaseDetail(n, projectTemplates).reason === "conflict") continue; // already broken
    out.push({ stage: n, declaredBy: after.declaredBy });
  }
  return out;
}
// THE ONE GATE for every service-template write. Returns true when the request was refused.
//
// It replaces a field-level check that compared the SUPPLIED phase map to the STORED one — which the
// re-audit walked straight past twice, because a template edit can change the effective phase set without
// touching the map: PUT prunes the map to the stages that still exist, so submitting the map UNCHANGED
// while dropping a stage from `stages` silently deleted a declaration and let a rival template's
// "collection" become the sole answer; and DELETE removes every declaration at once. Comparing EFFECT
// rather than the field catches all four routes with one rule, and cannot be walked around by finding a
// fifth way to reach the same outcome.
function rejectUnlessMayChangePhaseEffect(req, res, nextTemplates) {
  const changes = phaseEffectDetail(nextTemplates);
  // R-11 R-1 — A CONTRADICTION IS REFUSED FOR EVERYONE, including a manageRoles holder.
  //
  // This is the measured escalation: an authorised operator creates a template declaring a phase that
  // an existing template already declares differently. The name becomes unresolvable, which is served
  // as `internal`, and every client's collection set empties firm-wide. The authority gate was working
  // correctly — the operator WAS allowed to make the change — so authority was never the control that
  // could stop this.
  //
  // The distinction that makes the refusal safe is `reason`. "internal because nobody declared this
  // name" is an ordinary fail-closed state and stays allowed. "internal because two live templates
  // disagree" is a contradiction that cannot be what anyone intended, and no one is authorised to
  // create it, because it is not a decision — it is an ambiguity.
  const contradictions = newStagePhaseContradictions(nextTemplates);
  if (contradictions.length) {
    res.status(409).json({
      error: `This change would make ${contradictions.length} stage name(s) ambiguous, and every client would `
        + `immediately see nothing for them: ${contradictions.map((c) => `"${c.stage}" is declared as `
        + `${[...new Set(c.declaredBy.map((d) => d.phase))].join(" and ")} by `
        + `${c.declaredBy.map((d) => `"${d.template}"`).join(", ")}`).join("; ")}. `
        + `Use one phase for that stage name across templates.`,
      code: "STAGE_PHASE_CONFLICT",
      conflicts: contradictions,
    });
    return true;
  }
  if (accountCan(req.account, "manageRoles")) return false;
  if (!changes.length) return false;
  res.status(403).json({ error: STAGE_PHASE_AUTHORITY_ERROR });
  return true;
}

// T5: accounts subsystem — invite → signup → sign-in (self-contained, scrypt-hashed passwords).
const ACCOUNTS_PATH = path.join(DATA_DIR, "accounts.json");
let accounts = [];
try { if (fs.existsSync(ACCOUNTS_PATH)) accounts = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, "utf8")) || []; } catch (err) { console.error("Failed to load accounts:", err.message); }
// ACCOUNT IDS ARE NEVER REISSUED. This was "one past the highest id among the accounts that still
// exist", so deleting the highest-numbered account and restarting handed that id to the next person
// invited — along with the departed member's audit history and anything addressed to their id. The mark
// is persisted beside the accounts, only ever rises, and is the floor at boot even when the accounts it
// counted are gone. The reconciliation module reads the same file for the ids it plans.
const ACCOUNT_SEQUENCE_PATH = path.join(DATA_DIR, "account-sequence.json");
function readAccountHighWater() {
  try {
    const value = JSON.parse(fs.readFileSync(ACCOUNT_SEQUENCE_PATH, "utf8"));
    const high = Number(value?.highWater);
    return Number.isSafeInteger(high) && high > 0 ? high : 0;
  } catch { return 0; }
}
function persistAccountHighWater(value) {
  // MONOTONIC BY CONSTRUCTION, not by the discipline of its callers. "Only ever rises" was a claim about
  // every call site, and one of them broke it: the invite rollback restores the in-memory counter after a
  // failed write, so the next allocation would have written a LOWER number than the file already held.
  // No live id was ever at risk there — the rolled-back id belonged to nobody — but a mark that can move
  // backwards is one restore away from being the reuse it exists to prevent, and the invariant is cheaper
  // to enforce here than to re-derive at each caller.
  const next = Math.max(readAccountHighWater(), Number(value) || 0);
  return writeStoreFile(ACCOUNT_SEQUENCE_PATH, { highWater: next }, { trailingNewline: true });
}
// LOSING THIS FILE IS AN ERROR, NOT A FRESH START. Without the mark the sequence falls back to "highest
// surviving id", which is the reuse this exists to prevent — and it is now WORSE than before it existed,
// because a reissued id inherits the departed colleague's history BY ID, where a reused name at least
// had to be typed. A backup restore or a tidy-up reaches that state, so absence beside a populated
// account store refuses allocation and says so, loudly, rather than quietly starting again.
// The one-time initialisation is explicit: ACCOUNT_SEQUENCE_INIT=1 writes the derived floor and records
// it in the ledger, so the next reader can tell an initialisation from a loss.
let accountSequenceUnverified = false;
const accountIdsFromAccounts = () => accounts.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
// The ledger names the account on every invitation and every deletion, so it remembers ids the account
// store no longer has. It is capped, so it is a FLOOR and not a guarantee — which is exactly why its
// absence cannot license a fresh start on its own.
const accountIdsFromLedger = () => {
  try { return auditLog.reduce((m, e) => Math.max(m, asPositiveId(e?.facts?.accountId) || 0), 0); } catch { return 0; }
};
let accountSeq = Math.max(accountIdsFromAccounts(), readAccountHighWater());
function initialiseAccountSequence() {
  const persisted = readAccountHighWater();
  const derived = Math.max(accountIdsFromAccounts(), accountIdsFromLedger());
  accountSeq = Math.max(persisted, derived);
  if (persisted > 0) {
    // A restored backup, or a ledger that remembers a higher id, raises the mark at boot rather than at
    // the next creation: the id that must never be reissued is decided before anyone can ask for one.
    if (accountSeq > persisted) persistAccountHighWater(accountSeq);
    return;
  }
  if (derived === 0) { persistAccountHighWater(0); return; } // a genuinely empty deployment
  if (String(process.env.ACCOUNT_SEQUENCE_INIT || "").trim() === "1") {
    if (persistAccountHighWater(accountSeq)) {
      console.log(`[account-sequence] initialised at ${accountSeq} from the account store and the ledger.`);
      appendAudit(null, "security", `initialised the account id sequence at ${accountSeq}`, { highWater: accountSeq });
    } else {
      accountSequenceUnverified = true;
      console.error("[account-sequence] initialisation could not be written; account creation is refused.");
    }
    return;
  }
  accountSequenceUnverified = true;
  console.error(`[account-sequence] MISSING at ${ACCOUNT_SEQUENCE_PATH} while ${accounts.length} account(s) exist.`);
  console.error("[account-sequence] Account ids would be reissued, and a reissued id inherits the previous holder's history.");
  console.error(`[account-sequence] Account creation is REFUSED until the file is restored, or ACCOUNT_SEQUENCE_INIT=1 is set once (it would start at ${accountSeq}).`);
}
initialiseAccountSequence();
// The only place an account id is handed out. Returns null when the mark is unverified or cannot be
// persisted, and the caller refuses the creation: an id issued but not recorded is the id issued twice.
function allocateAccountId() {
  if (accountSequenceUnverified) {
    console.error("Account id allocation refused: the sequence store is missing and has not been initialised.");
    return null;
  }
  const next = accountSeq + 1;
  if (!persistAccountHighWater(next)) {
    console.error("Account id allocation refused: the sequence store could not be written.");
    return null;
  }
  accountSeq = next;
  return next;
}
// AN ON-DISK STORE IS A RECORD SINK TOO (AUD-R6-F-9). The sink inventory named appendAudit, executeOdoo
// and pushNotification and stopped there, while accounts.json is a durable record whose text fields come
// straight from a request body and are then composed into an invite email. Measured at 247778b: a
// 158-code-point display name with a U+202E and an `<img onerror=...>` in it was persisted verbatim.
// Neutralised HERE, at the write, on the same principle as executeOdoo — a route that sets one of these
// fields inherits the guard with no action by its author — and IN PLACE, so that every later reader of
// the object (the invite email is composed after this call) sees the value the record actually holds.
const ACCOUNT_TEXT_FIELDS = ["name", "role", "invitedBy"];
const ACCOUNT_TEXT_MAX = 120;
function neutraliseAccountText(list) {
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || typeof a !== "object") continue;
    for (const f of ACCOUNT_TEXT_FIELDS) {
      if (typeof a[f] !== "string") continue;
      const clean = boundCodePoints(denyRecordControls(a[f]).replace(/\s+/g, " ").trim(), ACCOUNT_TEXT_MAX);
      if (clean !== a[f]) a[f] = clean;
    }
  }
  return list;
}
function saveAccounts() {
  neutraliseAccountText(accounts);
  // UID 1305 — allowedPages and capabilities are NOT in ACCOUNT_TEXT_FIELDS, so a privilege write went
  // in raw. The structural pass that covers them now runs inside writeStoreFile, for every store; the
  // tight pass above still does its stricter job on the display fields.
  // Reports the outcome: TRUE on a confirmed write, FALSE on failure. It previously swallowed the
  // error and returned undefined, which let runStoreMigrationOnce record a migration whose write
  // never landed — and the one-shot ledger then skipped it forever, silently. Every existing caller
  // ignores the return value, so reporting it changes nothing for them.
  try { return writeStoreFile(ACCOUNTS_PATH, accounts); }
  catch (err) { console.error("Failed to save accounts:", err.message); return false; }
}

// Employee workspace stores. These are local application records, intentionally separate from Odoo:
// personal tasks and support tickets must remain available even when the ERP is unavailable.
const PERSONAL_TASKS_PATH = path.join(DATA_DIR, "personal-tasks.json");
const SUPPORT_TICKETS_PATH = path.join(DATA_DIR, "support-tickets.json");
const SUPPORT_MESSAGES_PATH = path.join(DATA_DIR, "support-ticket-messages.json");
const SUPPORT_ATTACHMENTS_PATH = path.join(DATA_DIR, "support-ticket-attachments.json");
const SUPPORT_FILES_DIR = path.join(DATA_DIR, "support-attachments");
const readWorkspaceStore = (file, fallback) => {
  try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback; }
  catch (err) { console.error(`Failed to load ${path.basename(file)}:`, err.message); return fallback; }
};
let personalTasks = readWorkspaceStore(PERSONAL_TASKS_PATH, []);
let supportTickets = readWorkspaceStore(SUPPORT_TICKETS_PATH, []);
let supportMessages = readWorkspaceStore(SUPPORT_MESSAGES_PATH, []);
let supportAttachments = readWorkspaceStore(SUPPORT_ATTACHMENTS_PATH, []);
if (!Array.isArray(personalTasks)) personalTasks = [];
if (!Array.isArray(supportTickets)) supportTickets = [];
if (!Array.isArray(supportMessages)) supportMessages = [];
if (!Array.isArray(supportAttachments)) supportAttachments = [];
let personalTaskSeq = personalTasks.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
let supportTicketSeq = supportTickets.reduce((m, x) => Math.max(m, Number(String(x.ticketId || "").replace(/\D/g, "")) || 0), 0);
const TASK_STATUSES = new Set(["open", "in_progress", "completed"]);
const PRIORITIES = new Set(["low", "medium", "high", "urgent"]);
const TICKET_STATUSES = new Set(["open", "in_progress", "waiting_for_requester", "resolved", "closed"]);
const WORKSPACE_TEXT_MAX = 4000;
const SUPPORT_FILE_MAX = 5 * 1024 * 1024;
const SUPPORT_FILE_TYPES = new Map([
  [".pdf", new Set(["application/pdf"])], [".txt", new Set(["text/plain"])],
  [".csv", new Set(["text/csv", "application/csv", "application/vnd.ms-excel"])],
  [".png", new Set(["image/png"])], [".jpg", new Set(["image/jpeg"])], [".jpeg", new Set(["image/jpeg"])],
  [".docx", new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document"])],
  [".xlsx", new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"])]
]);
const workspaceJson = (value) => JSON.stringify(value, null, 2);
const workspaceFailure = (point) => String(process.env.WORKSPACE_FAIL_POINT || "") === point;
// Workspace ticket creation is a multi-file transaction. Every byte is staged before any live path is
// replaced; if a replacement fails, the original bytes are restored and newly-created paths removed.
// WORKSPACE_FAIL_POINT is test-only fault injection used by the independent matrix.
function atomicWorkspaceCommit({ tickets, messages, attachments, fileWrites = [] }) {
  const stores = [
    ["ticket-store", SUPPORT_TICKETS_PATH, workspaceJson(tickets)],
    ["message-store", SUPPORT_MESSAGES_PATH, workspaceJson(messages)],
    ["attachment-store", SUPPORT_ATTACHMENTS_PATH, workspaceJson(attachments)],
  ];
  const files = fileWrites.map((f) => [f.point, f.path, f.bytes]);
  const all = [...stores, ...files];
  const stageDir = path.join(DATA_DIR, `.workspace-stage-${process.pid}-${crypto.randomUUID()}`);
  const originals = new Map(); const staged = [];
  try {
    fs.mkdirSync(stageDir, { recursive: true });
    for (const [point, target, content] of all) {
      if (workspaceFailure(point)) throw new Error(`workspace fault at ${point}`);
      const temp = path.join(stageDir, crypto.randomUUID());
      fs.writeFileSync(temp, content);
      staged.push([temp, path.resolve(target)]);
      originals.set(path.resolve(target), fs.existsSync(target) ? fs.readFileSync(target) : null);
    }
    for (const [point, target] of staged.map((x, i) => [all[i][0], x[1]])) {
      if (workspaceFailure(`commit-${point}`)) throw new Error(`workspace fault at commit-${point}`);
      const entry = staged.find((x) => x[1] === target);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // Windows cannot rename over an existing file. The original bytes are already captured, so
      // removing the live target here is recoverable by the rollback loop below.
      if (fs.existsSync(target)) fs.unlinkSync(target);
      fs.renameSync(entry[0], target);
    }
    fs.rmSync(stageDir, { recursive: true, force: true }); return true;
  } catch (err) {
    for (const [target, bytes] of originals) {
      try { if (bytes === null) { if (fs.existsSync(target)) fs.unlinkSync(target); } else fs.writeFileSync(target, bytes); } catch (restoreError) { console.error("Workspace rollback failed:", restoreError.message); }
    }
    try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
    console.error("Workspace transaction rolled back:", err.message); return false;
  }
}
function workspaceSnapshots(paths) {
  return paths.map((target) => {
    try {
      const stat = fs.statSync(target);
      return { target, kind: stat.isFile() ? "file" : "other", bytes: stat.isFile() ? fs.readFileSync(target) : null };
    } catch { return { target, kind: "missing", bytes: null }; }
  });
}
function restoreWorkspaceSnapshots(snapshots) {
  for (const snapshot of snapshots) {
    if (snapshot.kind === "file") { fs.mkdirSync(path.dirname(snapshot.target), { recursive: true }); fs.writeFileSync(snapshot.target, snapshot.bytes); }
    else if (snapshot.kind === "missing" && fs.existsSync(snapshot.target) && fs.statSync(snapshot.target).isFile()) fs.unlinkSync(snapshot.target);
  }
}
function workspaceAuditOrRollback(req, message, facts, snapshots, restoreMemory, auditState = null) {
  const entry = appendAudit(req, "workspace", message, facts);
  if (entry.durable) return true;
  retractAudit(entry);
  try { restoreWorkspaceSnapshots(snapshots); } catch (err) { console.error("Workspace audit rollback failed:", err.message); }
  restoreMemory();
  if (auditState) { auditLog = auditState.entries; auditSeq = auditState.seq; }
  return false;
}
const validWorkspaceText = (value, max = WORKSPACE_TEXT_MAX) => String(value ?? "").trim().slice(0, max);
const validDueDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const s = String(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!match) return undefined;
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3]);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return month >= 1 && month <= 12 && day >= 1 && day <= days ? s : undefined;
};
const TICKET_TRANSITIONS = {
  open: new Set(["in_progress"]), in_progress: new Set(["waiting_for_requester", "resolved"]),
  waiting_for_requester: new Set(["in_progress"]), resolved: new Set(["in_progress", "closed"]), closed: new Set(),
};
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
const positiveOoxmlLimit = (name, fallback) => { const value = Number(process.env[name]); return Number.isSafeInteger(value) && value > 0 ? value : fallback; };
const OOXML_MAX_ENTRIES = positiveOoxmlLimit("OOXML_MAX_ENTRIES", 256);
const OOXML_MAX_ENTRY_BYTES = positiveOoxmlLimit("OOXML_MAX_ENTRY_BYTES", 8 * 1024 * 1024);
const OOXML_MAX_TOTAL_BYTES = positiveOoxmlLimit("OOXML_MAX_TOTAL_BYTES", 24 * 1024 * 1024);
const OOXML_MAX_COMPRESSION_RATIO = positiveOoxmlLimit("OOXML_MAX_COMPRESSION_RATIO", 100);
const OOXML_MAX_XML_BYTES = positiveOoxmlLimit("OOXML_MAX_XML_BYTES", 2 * 1024 * 1024);
function readZipEntries(data) {
  const eocd = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > data.length || eocd + 22 + data.readUInt16LE(eocd + 20) !== data.length) return null;
  if (data.readUInt16LE(eocd + 4) !== 0 || data.readUInt16LE(eocd + 6) !== 0) return null;
  const entries = data.readUInt16LE(eocd + 10); const cdSize = data.readUInt32LE(eocd + 12); const cdOffset = data.readUInt32LE(eocd + 16);
  if (!entries || entries > OOXML_MAX_ENTRIES || data.readUInt16LE(eocd + 8) !== entries || cdOffset + cdSize > eocd) return null;
  const centralEntries = []; const centralNames = new Set(); let cursor = cdOffset; let declaredTotal = 0;
  for (let i = 0; i < entries; i += 1) {
    if (cursor + 46 > data.length || data.readUInt32LE(cursor) !== 0x02014b50) return null;
    const flags = data.readUInt16LE(cursor + 8); const method = data.readUInt16LE(cursor + 10); const expectedCrc = data.readUInt32LE(cursor + 16); const compressedSize = data.readUInt32LE(cursor + 20); const uncompressedSize = data.readUInt32LE(cursor + 24); const nameLength = data.readUInt16LE(cursor + 28); const extraLength = data.readUInt16LE(cursor + 30); const commentLength = data.readUInt16LE(cursor + 32); const localOffset = data.readUInt32LE(cursor + 42);
    const nameEnd = cursor + 46 + nameLength; const name = data.subarray(cursor + 46, nameEnd).toString("utf8");
    if (flags & 1 || !name || centralNames.has(name) || ![0, 8].includes(method) || nameEnd + extraLength + commentLength > data.length || localOffset + 30 > cdOffset || data.readUInt32LE(localOffset) !== 0x04034b50 || uncompressedSize > OOXML_MAX_ENTRY_BYTES || (uncompressedSize > 0 && (!compressedSize || uncompressedSize > compressedSize * OOXML_MAX_COMPRESSION_RATIO))) return null;
    declaredTotal += uncompressedSize; if (declaredTotal > OOXML_MAX_TOTAL_BYTES) return null;
    centralNames.add(name); centralEntries.push({ flags, method, expectedCrc, compressedSize, uncompressedSize, localOffset, name }); cursor = nameEnd + extraLength + commentLength;
  }
  if (cursor !== cdOffset + cdSize) return null;
  const ordered = [...centralEntries].sort((a, b) => a.localOffset - b.localOffset); const result = new Map(); let actualTotal = 0;
  for (let i = 0; i < ordered.length; i += 1) {
    const { flags, method, expectedCrc, compressedSize, uncompressedSize, localOffset, name } = ordered[i]; const nextBoundary = ordered[i + 1]?.localOffset ?? cdOffset;
    if (nextBoundary <= localOffset || data.readUInt32LE(localOffset) !== 0x04034b50) return null;
    const localFlags = data.readUInt16LE(localOffset + 6); const localMethod = data.readUInt16LE(localOffset + 8); const localCrc = data.readUInt32LE(localOffset + 14); const localCompressedSize = data.readUInt32LE(localOffset + 18); const localUncompressedSize = data.readUInt32LE(localOffset + 22); const localNameLength = data.readUInt16LE(localOffset + 26); const localExtraLength = data.readUInt16LE(localOffset + 28); const localNameEnd = localOffset + 30 + localNameLength; const payloadEnd = localNameEnd + localExtraLength + compressedSize;
    const descriptor = Boolean(flags & 0x08);
    if (localFlags & 1 || localFlags !== flags || localMethod !== method || data.subarray(localOffset + 30, localNameEnd).toString("utf8") !== name || payloadEnd > nextBoundary) return null;
    if (!descriptor && (localCrc !== expectedCrc || localCompressedSize !== compressedSize || localUncompressedSize !== uncompressedSize)) return null;
    if (descriptor && ((localCrc && localCrc !== expectedCrc) || (localCompressedSize && localCompressedSize !== compressedSize) || (localUncompressedSize && localUncompressedSize !== uncompressedSize))) return null;
    const compressed = data.subarray(localNameEnd + localExtraLength, payloadEnd); let content; const remaining = OOXML_MAX_TOTAL_BYTES - actualTotal; if (remaining < 0) return null;
    try { content = method === 0 ? compressed : zlib.inflateRawSync(compressed, { maxOutputLength: Math.max(1, Math.min(OOXML_MAX_ENTRY_BYTES, remaining)) }); } catch { return null; }
    actualTotal += content.length; if (content.length > OOXML_MAX_ENTRY_BYTES || actualTotal > OOXML_MAX_TOTAL_BYTES || (content.length > 0 && (!compressed.length || content.length > compressed.length * OOXML_MAX_COMPRESSION_RATIO)) || content.length !== uncompressedSize || crc32(content) !== expectedCrc) return null;
    if (descriptor) {
      const descriptorSigned = payloadEnd + 16 <= nextBoundary && data.readUInt32LE(payloadEnd) === 0x08074b50; const descriptorOffset = descriptorSigned ? payloadEnd + 4 : payloadEnd;
      if (descriptorOffset + 12 > nextBoundary) return null;
      const descriptorCrc = data.readUInt32LE(descriptorOffset); const descriptorCompressedSize = data.readUInt32LE(descriptorOffset + 4); const descriptorUncompressedSize = data.readUInt32LE(descriptorOffset + 8);
      if (descriptorOffset + 12 !== nextBoundary || descriptorCrc !== expectedCrc || descriptorCompressedSize !== compressedSize || descriptorUncompressedSize !== uncompressedSize) return null;
    }
    else if (payloadEnd !== nextBoundary) return null;
    result.set(name, content);
  }
  return result;
}
function parseSimpleXml(data) {
  if (!Buffer.isBuffer(data) || data.length > OOXML_MAX_XML_BYTES) return null;
  let text; try { text = new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^\uFEFF/, ""); } catch { return null; } if (!text.trim()) return null;
  const ncName = /^[\p{L}_][\p{L}\p{N}_.-]*$/u; const qName = (value) => { const parts = value.split(":"); if (parts.length > 2 || !parts.every((part) => ncName.test(part))) return null; return parts.length === 2 ? { prefix: parts[0], local: parts[1] } : { prefix: "", local: parts[0] }; };
  const xmlNamespace = "http://www.w3.org/XML/1998/namespace"; const xmlnsNamespace = "http://www.w3.org/2000/xmlns/";
  const validXmlCharacter = (point) => point === 0x9 || point === 0xa || point === 0xd || (point >= 0x20 && point <= 0xd7ff) || (point >= 0xe000 && point <= 0xfffd) || (point >= 0x10000 && point <= 0x10ffff);
  for (const character of text) if (!validXmlCharacter(character.codePointAt(0))) return null;
  const decodeXml = (value) => {
    const named = { amp: "&", lt: "<", gt: ">", apos: "'", quot: '"' }; let decoded = ""; let cursor = 0;
    const appendLiteral = (literal) => { for (const character of literal) if (!validXmlCharacter(character.codePointAt(0))) return false; decoded += literal; return true; };
    while (cursor < value.length) {
      const amp = value.indexOf("&", cursor); if (amp < 0) return appendLiteral(value.slice(cursor)) ? decoded : null;
      if (!appendLiteral(value.slice(cursor, amp))) return null; const semicolon = value.indexOf(";", amp + 1); if (semicolon < 0) return null; const reference = value.slice(amp + 1, semicolon); let character;
      if (Object.prototype.hasOwnProperty.call(named, reference)) character = named[reference];
      else if (/^#\d+$/.test(reference) || /^#x[0-9A-Fa-f]+$/.test(reference)) { const point = Number.parseInt(reference.slice(reference[1]?.toLowerCase() === "x" ? 2 : 1), reference[1]?.toLowerCase() === "x" ? 16 : 10); if (!Number.isInteger(point) || !validXmlCharacter(point)) return null; character = String.fromCodePoint(point); }
      else return null;
      decoded += character; cursor = semicolon + 1;
    }
    return decoded;
  };
  const tokens = []; for (let position = 0; position < text.length;) {
    if (text[position] !== "<") { const end = text.indexOf("<", position); tokens.push({ type: "text", value: text.slice(position, end < 0 ? text.length : end) }); position = end < 0 ? text.length : end; continue; }
    if (text.startsWith("<!--", position)) { const end = text.indexOf("-->", position + 4); if (end < 0) return null; tokens.push({ type: "comment", value: text.slice(position + 4, end) }); position = end + 3; continue; }
    if (text.startsWith("<![CDATA[", position)) { const end = text.indexOf("]]>", position + 9); if (end < 0) return null; tokens.push({ type: "cdata", value: text.slice(position + 9, end) }); position = end + 3; continue; }
    if (text.startsWith("<?", position)) { const end = text.indexOf("?>", position + 2); if (end < 0) return null; tokens.push({ type: "processing", value: text.slice(position, end + 2), position }); position = end + 2; continue; }
    let quote = ""; let end = -1; for (let index = position + 1; index < text.length; index += 1) { const character = text[index]; if (quote) { if (character === quote) quote = ""; } else if (character === '"' || character === "'") quote = character; else if (character === ">") { end = index; break; } } if (end < 0 || quote) return null; tokens.push({ type: "markup", value: text.slice(position, end + 1) }); position = end + 1;
  }
  const tags = []; const stack = []; const namespaces = []; let root = null; let declarationSeen = false;
  for (const token of tokens) {
    const item = token.value;
    if (token.type === "comment") { if (item.includes("--") || item.endsWith("-")) return null; continue; }
    if (token.type === "processing") {
      const body = item.slice(2, -2); const targetMatch = /^([^\s?]+)(?:\s+[^]*)?$/.exec(body); const target = targetMatch?.[1]; if (!target || !qName(target)) return null;
      if (target.toLowerCase() === "xml") {
        if (target !== "xml" || declarationSeen || token.position !== 0 || root || stack.length) return null;
        const declaration = /^\s+version\s*=\s*(["'])1\.0\1(?:\s+encoding\s*=\s*(["'])([A-Za-z][A-Za-z0-9._-]*)\2)?(?:\s+standalone\s*=\s*(["'])(yes|no)\4)?\s*$/.exec(body.slice(3));
        if (!declaration || (declaration[3] && !/^utf-8$/i.test(declaration[3]))) return null; declarationSeen = true;
      }
      continue;
    }
    if (token.type === "cdata") { if (!stack.length) return null; continue; }
    if (token.type === "text") { if ((!stack.length && item.trim()) || item.includes("]]>") || decodeXml(item) === null) return null; continue; }
    if (item.startsWith("</")) { const name = /^<\/([\w:.-]+)>$/.exec(item)?.[1]; if (!name || stack.pop() !== name) return null; namespaces.pop(); continue; }
    if (item.startsWith("<!")) return null;
    const opening = /^<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>$/.exec(item); if (!opening || !qName(opening[1])) return null;
    if (!stack.length && root) return null;
    const attrs = {}; const attrNames = new Set(); const attrText = opening[2]; const attrPattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let attr; while ((attr = attrPattern.exec(attrText))) {
      const name = attr[1]; const rawValue = attr[2] ?? attr[3]; const value = rawValue.includes("<") ? null : decodeXml(rawValue); if (attrNames.has(name) || !qName(name) || value === null) return null; attrNames.add(name); attrs[name] = value;
    }
    if (attrText.replace(attrPattern, "").trim()) return null; const inherited = namespaces.at(-1) || {}; const current = { ...inherited };
    for (const [name, value] of Object.entries(attrs)) {
      if (name === "xmlns") { if (value === xmlNamespace || value === xmlnsNamespace) return null; current[""] = value; }
      else if (name.startsWith("xmlns:")) { const declaration = qName(name.slice(6)); if (!declaration || declaration.prefix || !declaration.local || declaration.local === "xmlns" || !value || value === xmlnsNamespace || (declaration.local === "xml" ? value !== xmlNamespace : value === xmlNamespace)) return null; current[declaration.local] = value; }
    }
    const expandedAttributes = new Set(); for (const name of Object.keys(attrs)) { if (name === "xmlns" || name.startsWith("xmlns:")) continue; const attribute = qName(name); if (attribute.prefix && attribute.prefix !== "xml" && !Object.prototype.hasOwnProperty.call(current, attribute.prefix)) return null; const attributeNamespace = attribute.prefix === "xml" ? xmlNamespace : (attribute.prefix ? current[attribute.prefix] : ""); const expandedName = `${attributeNamespace}\u0000${attribute.local}`; if (expandedAttributes.has(expandedName)) return null; expandedAttributes.add(expandedName); }
    const qualified = qName(opening[1]); const prefix = qualified.prefix; if (prefix === "xmlns" || (prefix && prefix !== "xml" && !Object.prototype.hasOwnProperty.call(current, prefix))) return null; const node = { name: opening[1], attrs, namespace: prefix === "xml" ? xmlNamespace : (current[prefix] || null) }; if (!root) root = node; tags.push(node);
    if (opening[3] !== "/") { stack.push(opening[1]); namespaces.push(current); }
  }
  return root && stack.length === 0 ? { root, tags } : null;
}
function validOoxmlZip(data, kind) {
  const entries = readZipEntries(data); if (!entries) return false;
  const required = kind === "docx" ? ["[Content_Types].xml", "_rels/.rels", "word/document.xml"] : ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml"];
  if (!required.every((name) => entries.has(name))) return false;
  const types = parseSimpleXml(entries.get("[Content_Types].xml")); const rels = parseSimpleXml(entries.get("_rels/.rels")); const root = parseSimpleXml(entries.get(kind === "docx" ? "word/document.xml" : "xl/workbook.xml"));
  const opcTypesNamespace = "http://schemas.openxmlformats.org/package/2006/content-types"; const opcRelationshipsNamespace = "http://schemas.openxmlformats.org/package/2006/relationships";
  if (!types || types.root.name.split(":").pop() !== "Types" || types.root.namespace !== opcTypesNamespace || !rels || rels.root.name.split(":").pop() !== "Relationships" || rels.root.namespace !== opcRelationshipsNamespace || !root) return false;
  const overrides = new Map(types.tags.filter((node) => node.name.split(":").pop() === "Override" && node.namespace === opcTypesNamespace).map((node) => [node.attrs.PartName, node.attrs.ContentType]));
  const relationships = rels.tags.filter((node) => node.name.split(":").pop() === "Relationship" && node.namespace === opcRelationshipsNamespace); const officeType = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument";
  const target = kind === "docx" ? "word/document.xml" : "xl/workbook.xml"; const contentType = kind === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
  const rootLocalName = root.root.name.split(":").pop();
  const expectedNamespace = kind === "docx" ? "http://schemas.openxmlformats.org/wordprocessingml/2006/main" : "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  return overrides.get(`/${target}`) === contentType && relationships.some((node) => node.attrs.Type === officeType && node.attrs.Target === target) && rootLocalName === (kind === "docx" ? "document" : "workbook") && root.root.namespace === expectedNamespace;
}
const signatureValid = (ext, data) => {
  if (ext === ".pdf") return data.subarray(0, 5).toString("ascii") === "%PDF-";
  if (ext === ".png") return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (ext === ".jpg" || ext === ".jpeg") return data.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (ext === ".docx") return validOoxmlZip(data, "docx");
  if (ext === ".xlsx") return validOoxmlZip(data, "xlsx");
  if ([".txt", ".csv"].includes(ext)) return !data.includes(0);
  return false;
};
const workspaceAccountId = (req) => Number(req.account?.id);
const ticketFor = (ticket, req) => {
  const id = workspaceAccountId(req);
  return ticket && (Number(ticket.requesterAccountId) === id || Number(ticket.recipientAccountId) === id);
};
const ticketView = (ticket, req, full = false) => ({
  ticketId: ticket.ticketId, requesterAccountId: ticket.requesterAccountId,
  requester: accounts.find((a) => Number(a.id) === Number(ticket.requesterAccountId))?.name || "Unknown",
  recipientAccountId: ticket.recipientAccountId,
  recipient: accounts.find((a) => Number(a.id) === Number(ticket.recipientAccountId))?.name || "Unknown",
  subject: ticket.subject, message: full ? ticket.message : `${ticket.message}`.slice(0, 160),
  priority: ticket.priority, dueDate: ticket.dueDate, status: ticket.status,
  createdAt: ticket.createdAt, updatedAt: ticket.updatedAt,
  attachments: (supportAttachments.filter((a) => a.ticketId === ticket.ticketId)).map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, size: a.size, uploadedByAccountId: a.uploadedByAccountId, uploadedAt: a.uploadedAt, downloadUrl: `/integrations/odoo/support/tickets/${encodeURIComponent(ticket.ticketId)}/attachments/${a.id}` })),
  messages: full ? supportMessages.filter((m) => m.ticketId === ticket.ticketId) : undefined,
});
function authorizedWorkspaceRecipient(id, requesterId) {
  const a = accounts.find((x) => Number(x.id) === Number(id) && x.status === "active");
  const requester = accounts.find((x) => Number(x.id) === Number(requesterId));
  return a && requester && a.roleKey !== "client" && Number(a.id) !== Number(requesterId)
    && sameCompany(a, requester.companyId) ? a : null;
}
function parseSupportFile(raw) {
  if (!raw || typeof raw !== "object") return { value: null };
  const fileName = String(raw.fileName || "").trim();
  const safeName = path.basename(fileName);
  const ext = path.extname(safeName).toLowerCase();
  const mimeType = String(raw.mimeType || "").toLowerCase();
  if (!fileName || safeName !== fileName || /[\0\r\n]/.test(fileName) || !SUPPORT_FILE_TYPES.has(ext) || !SUPPORT_FILE_TYPES.get(ext).has(mimeType)) return { error: "This file type or filename is not allowed." };
  if (typeof raw.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw.data)) return { error: "The attachment data is invalid." };
  const data = Buffer.from(raw.data, "base64");
  if (!data.length || data.length > SUPPORT_FILE_MAX) return { error: "Attachments must be between 1 byte and 5 MB." };
  if (!signatureValid(ext, data)) return { error: "The attachment content does not match its declared file type." };
  return { value: { fileName: safeName, ext, mimeType, data } };
}
// T1: an account's clientId is the Odoo COMPANY id (res.partner, is_company) whose data this login
// may see. Anything that isn't a positive integer becomes null — and null means NO client
// association, which the scoping helpers treat as fail-closed. Never a credential; auth is unaffected.
function sanitizeClientId(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}
// ── T1.5 — per-contact portal CATEGORIES ───────────────────────────────────────────────────────────
// Which sections of their portal a client contact may see. Two, matching the portal's two sections:
//   collection — the documents & requests card. READ enforcement only, as of T1.6-a: the client write
//                surface (POST /tasks/:id/{attachment,message}) is refused for every client account by
//                actorTaskWriteDenial and is not category-gated. See the T1.6-b UID.
//   progress   — the engagement timeline, monthly closings and the updates feed
// Closings rides with `progress` deliberately: the browser computes closing cells from the SAME task
// array that feeds the timeline, so granting one without the other yields a card of FALSE percentages
// rather than a withheld one. A wrong number is worse than a missing one.
const PORTAL_CATEGORIES = ["collection", "progress"];
// Absent/null means BOTH — byte-identical to today's portal, so this can only ever NARROW a contact's
// access, never widen it, and no account migration is required.
const PORTAL_CATEGORY_DEFAULT = [...PORTAL_CATEGORIES];
// THE null-VS-EMPTY CLIFF, guarded deliberately: null means "not set ⇒ default", [] means "the operator
// ticked nothing ⇒ grant nothing". Different answers, so only a NON-ARRAY collapses to null. Writing
// `req.body.portalCategories || null` anywhere would silently turn a deliberate [] into a FULL grant —
// the exact inversion this guard exists to prevent.
function sanitizePortalCategories(raw) {
  if (!Array.isArray(raw)) return null;
  // Genuine strings only. String(c) would coerce a NESTED ARRAY whose toString happens to match — e.g.
  // [["collection"]] — into a valid key. Harmless today (the closed set bounds the result either way),
  // but a coercion nobody intended is not a thing to leave in an authority input.
  return [...new Set(raw.filter((c) => typeof c === "string").map((c) => c.trim()).filter((c) => PORTAL_CATEGORIES.includes(c)))];
}
// The effective grant. Non-clients hold no portal categories at all (they have no portal), so consumers
// never have to special-case staff.
function portalCategoriesFor(account) {
  if (!account || account.roleKey !== "client") return [];
  const stored = account.portalCategories;
  // "Not set" is null/undefined ONLY. Audit fix (T1.6-a issue 2): every OTHER non-array is a BROKEN
  // authority value, and a broken authority value must DENY loudly, not default quietly. Before T1.6 this
  // helper decided nothing, so leniency here was cosmetic; it now decides five client-reachable reads, so
  // a stray string/number/object collapsing to the FULL grant would hand over the whole portal. No API
  // path can store a non-array today (sanitizePortalCategories guards both writers) — which is exactly
  // why a value that IS one means something already went wrong, and guessing is the wrong response.
  if (stored === null || stored === undefined) return [...PORTAL_CATEGORY_DEFAULT];
  if (!Array.isArray(stored)) {
    console.error(`[portal] account ${account.id ?? "?"} has a malformed portalCategories (${typeof stored}) — denying every portal section until it is re-saved.`);
    return [];
  }
  // STRICT on the read path: a stored value must already BE a canonical key.
  //
  // The first audit fix routed this through sanitizePortalCategories to stop read and write drifting.
  // That was wrong in one specific way, and the re-audit caught it: the write sanitizer .trim()s, so a
  // stored [" progress "] — which granted NOTHING before — was REPAIRED UPWARD into the whole progress
  // section: milestones, the timeline, /engagements and the CRM feed. That is the same fail-open the
  // guard three lines above exists to prevent, in the same function. A broken authority value must deny;
  // repairing one in the GRANTING direction is guessing, and guessing open is the worst kind.
  //
  // Normalisation stays where it belongs — on the WRITER, which is the only thing that should decide
  // what a value becomes. De-duplication is kept because it cannot widen: it only collapses repeats.
  return [...new Set(stored.filter((c) => PORTAL_CATEGORIES.includes(c)))];
}
// T1.3: write-time verification for a provisioned clientId. sanitizeClientId only bounds the SHAPE
// (a positive integer); this confirms the id actually resolves to a client COMPANY in Odoo, so an
// operator cannot silently tag an account with an arbitrary partner id. Best-effort by design: a bad
// id is REJECTED only when Odoo can answer; an Odoo OUTAGE must not block member provisioning, so an
// unreachable Odoo lets the shape-checked id through rather than failing the write. null (no/cleared
// association) is always allowed and fails closed downstream. Returns { ok, value?, reason?, unverified? }.
async function verifyClientCompanyId(rawClientId) {
  const id = sanitizeClientId(rawClientId);
  if (id === null) return { ok: true, value: null };
  try {
    const [p] = await executeOdoo("res.partner", "read", [[id]], { fields: ["is_company"] });
    if (!p) return { ok: false, reason: "That client company was not found in Odoo." };
    if (!p.is_company) return { ok: false, reason: "That id is a contact, not a company — pick a client company." };
    // R-8b — THE CONSUMER GATE. Existing-and-is-a-company was never enough: two rows can both satisfy
    // it and denote one client, and then the id is not a tenancy key at all. Detect and refuse; never
    // choose between them.
    const amb = await clientCompanyAmbiguity(id);
    if (!amb.ok) return { ok: false, reason: "The client company could not be verified as unique right now, so the account was not bound. Try again once Odoo is reachable." };
    if (amb.ambiguous) return { ok: false, reason: ambiguousCompanyError(amb.ids) };
    return { ok: true, value: id };
  } catch (_) {
    // FAIL CLOSED (R-8b). This previously returned { ok:true, unverified:true } so an Odoo outage would
    // not block provisioning. That trade is right for a check that only asks "does this id exist" and
    // wrong for one that decides a TENANCY KEY: an outage is exactly when uniqueness cannot be
    // established, and admitting the bind writes a clientId nobody has verified. The cost is that
    // binding a client is unavailable while Odoo is down; provisioning an account WITHOUT a clientId is
    // unaffected, because a null id returns above before any Odoo call.
    return { ok: false, reason: "Odoo could not be reached, so the client company could not be verified. The account was not bound — try again when Odoo is available." };
  }
}
// Passwords are hashed and checked in server/account-password.mjs (1811): setAccountPassword() is the one writer of
// passwordHash, and it applies shared/password-rule.mjs first. This file has no hashing function of its own.
// Password for an admin-issued reset. crypto.randomInt is rejection-sampled (no modulo bias), and the
// alphabet drops the look-alikes (0/O, 1/l/I) because this string gets read aloud or retyped by hand.
// 16 chars from 56 symbols ≈ 93 bits. The caller hashes it immediately; it is never stored in clear.
const PASSWORD_RESET_TTL_MS = Number(process.env.PASSWORD_RESET_TTL_MS) > 0 ? Number(process.env.PASSWORD_RESET_TTL_MS) : 15 * 60 * 1000;
const PASSWORD_RESET_ACTION = "dashboard-password-reset";
const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
const INVITE_ACTION = "dashboard-account-invitation";
function hashResetToken(token) {
  return crypto.createHash("sha256").update(String(token), "utf8").digest("hex");
}
function issueInvitationToken(account) {
  const token = crypto.randomBytes(32).toString("base64url");
  const issuedAt = Date.now();
  account.inviteTokenHash = hashResetToken(token);
  account.inviteTokenAction = INVITE_ACTION;
  account.inviteIssuedAt = new Date(issuedAt).toISOString();
  account.inviteExpiresAt = new Date(issuedAt + INVITE_TTL_MS).toISOString();
  account.inviteUsedAt = null;
  delete account.inviteToken;
  return token;
}
const INVITATION_STATE_FIELDS = Object.freeze(["inviteToken", "inviteTokenHash", "inviteTokenAction", "inviteIssuedAt", "inviteExpiresAt", "inviteUsedAt"]);
function captureInvitationState(account) {
  return Object.fromEntries(INVITATION_STATE_FIELDS.filter((key) => Object.hasOwn(account, key)).map((key) => [key, account[key]]));
}
function restoreInvitationState(account, prior) {
  for (const key of INVITATION_STATE_FIELDS) delete account[key];
  Object.assign(account, prior);
}
function issuePasswordReset(a) {
  const token = crypto.randomBytes(32).toString("base64url");
  const issuedAt = Date.now();
  a.passwordResetTokenHash = hashResetToken(token);
  a.passwordResetAction = PASSWORD_RESET_ACTION;
  a.passwordResetIssuedAt = new Date(issuedAt).toISOString();
  a.passwordResetExpiresAt = new Date(issuedAt + PASSWORD_RESET_TTL_MS).toISOString();
  return token;
}
function passwordResetLink(req, token) {
  return `${inviteBaseUrl(req)}/?reset=${encodeURIComponent(token)}`;
}
async function sendPasswordResetEmail(account, link) {
  if (!emailConfig.host || !emailConfig.user) return { emailed: false, reason: "SMTP not configured" };
  try {
    const transporter = nodemailer.createTransport({ host: emailConfig.host, port: Number(emailConfig.port) || 587, secure: Boolean(emailConfig.secure), auth: { user: emailConfig.user, pass: emailConfig.pass || "" } });
    await transporter.sendMail({
      from: `"${emailConfig.fromName || "Kozman & Co."}" <${emailConfig.fromEmail || emailConfig.user}>`,
      to: account.email,
      subject: "Reset your Kozman & Co. dashboard password",
      text: `Hi ${account.name},\n\nUse this link to reset your dashboard password. It expires in 15 minutes and can be used once:\n${link}\n\nIf you did not request this, you can ignore this message.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#0f172a"><p>Hi ${escapeHtml(account.name)},</p><p>Use the link below to reset your dashboard password. It expires in 15 minutes and can be used once.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;padding:11px 20px;background:#15B6A0;color:#06231F;border-radius:10px;text-decoration:none;font-weight:600">Reset password &rarr;</a></p><p style="color:#64748b;font-size:12px">If you did not request this, you can ignore this message.</p></div>`,
    });
    return { emailed: true };
  } catch (err) {
    console.error("Password reset email failed:", err.message);
    return { emailed: false, reason: "delivery failed" };
  }
}
// End every live session belonging to one account. Without this a reset is only half a lockout: an
// already signed-in tab keeps working on the OLD password. Best-effort by design — the reset has
// already been persisted by the time this runs, so a store that cannot enumerate must not fail it.
// session-file-store exposes list/get/destroy (NOT `all`, and its session records do not carry their
// own sid) — so enumerate sids from the file names, read each one, and destroy the matches.
function destroyAccountSessions(accountId) {
  return new Promise((resolve) => {
    if (typeof sessionStore.list !== "function" || typeof sessionStore.get !== "function") { resolve(0); return; }
    sessionStore.list((err, files) => {
      const sids = (!err && Array.isArray(files) ? files : []).map((f) => String(f).replace(/\.json$/i, "")).filter(Boolean);
      if (!sids.length) { resolve(0); return; }
      const doomed = [];
      let pending = sids.length;
      const sweep = () => {
        if (pending > 0) return;
        if (!doomed.length) { resolve(0); return; }
        let left = doomed.length;
        doomed.forEach((sid) => sessionStore.destroy(sid, () => { left -= 1; if (left === 0) resolve(doomed.length); }));
      };
      sids.forEach((sid) => sessionStore.get(sid, (e, sess) => {
        if (!e && sess && Number(sess.accountId) === Number(accountId)) doomed.push(sid);
        pending -= 1;
        sweep();
      }));
    });
  });
}
// Shapes an account for the browser. T1.2: clientName is DERIVED here from clientId and is never
// stored on the account — any legacy stored value is destructured away so it cannot leak or drift.
// No clientId ⇒ no clientName (fail-consistent with the T1.1 scoping). Async because resolving the
// company name is an Odoo read (cached after the first hit).
async function publicAccount(a) {
  if (!a) return null;
  const { passwordHash, inviteToken, inviteTokenHash, inviteTokenAction, inviteIssuedAt, inviteExpiresAt, inviteUsedAt,
    passwordResetTokenHash, passwordResetAction, passwordResetIssuedAt, passwordResetExpiresAt, clientName: _storedClientNameIgnored, ...rest } = a;
  const derivedClientName = a.clientId ? await clientCompanyDisplayName(a.clientId) : null;
  return {
    ...rest,
    roleTemplateKey: accountRoleTemplateKey(a),
    // The CRM capabilities are withheld from everyone but the Administrator until the CRM is released:
    // the same function as the CRM gate, so the page and the API agree (crmReleasedFor).
    resolvedCapabilities: crmVisibleCapabilities(a, resolveCapabilities(a, roles)),
    securityRank: accountSecurityRank(a),
    clientName: derivedClientName,
    hasPassword: Boolean(passwordHash),
  };
}
// ESCAPING BELONGS AT RENDERING, IN THE ENCODING OF THE SURFACE DOING IT (AUD-R6-F-9).
//
// This application composes a `text/html` part, so it IS the renderer of that surface and it owes that
// surface its own escaping. Measured at 247778b: an invite created with the display name
// `Ana <img src=q onerror=BOOM> <U+202E>gnp.exe` reached the HTML part verbatim — active content into a
// mail client that executes it, and a bidi override in a message that also carries a live invite token,
// the one credential this path exists to protect.
//
// This is escaping at a BOUNDARY, not at storage. AUD-R4-B-2 removed a storage escape and was right to:
// a stored value has more than one consumer and they do not agree. The correction was never "do not
// escape", it was "encode for the consumer you do not control, at THAT consumer's boundary". This is
// that boundary. The `text` part is left unescaped, because plain text is a different surface with a
// different encoding, which is the whole point.
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
async function sendInviteEmail(account, inviteLink) {
  if (!emailConfig.host || !emailConfig.user) return { emailed: false, reason: "SMTP not configured" };
  try {
    const transporter = nodemailer.createTransport({
      host: emailConfig.host,
      port: Number(emailConfig.port) || 587,
      secure: Boolean(emailConfig.secure),
      auth: { user: emailConfig.user, pass: emailConfig.pass || "" },
    });
    await transporter.sendMail({
      from: `"${emailConfig.fromName || "Kozman & Co."}" <${emailConfig.fromEmail || emailConfig.user}>`,
      to: account.email,
      subject: "You've been invited to the Kozman & Co. dashboard",
      text: `Hi ${account.name},\n\nYou've been added to the Kozman & Co. dashboard as ${account.role}.\nFinish setting up your account here:\n${inviteLink}\n\nThis link is unique to you.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;color:#0f172a"><p>Hi ${escapeHtml(account.name)},</p><p>You've been added to the <strong>Kozman &amp; Co.</strong> dashboard as <strong>${escapeHtml(account.role)}</strong>.</p><p><a href="${escapeHtml(inviteLink)}" style="display:inline-block;padding:11px 20px;background:#15B6A0;color:#06231F;border-radius:10px;text-decoration:none;font-weight:600">Finish setting up your account &rarr;</a></p><p style="color:#64748b;font-size:12px">Or paste this link into your browser: ${escapeHtml(inviteLink)}</p></div>`,
    });
    return { emailed: true };
  } catch (err) {
    console.error("Invite email failed:", err.message);
    return { emailed: false, reason: err.message };
  }
}

function resolvedProjectTemplate(templateName) {
  const template = projectTemplates.find((item) => item.name === templateName) || projectTemplates[0];
  if (!template.cloneOf) return template;
  return projectTemplates.find((item) => item.name === template.cloneOf) || template;
}

app.use(cors({
  origin: process.env.FRONTEND_URL || frontendUrl,
  credentials: true
}));
app.use(express.json({ limit: "60mb" }));
const FileStore = FileStoreFactory(session);
// Hoisted (was inline in session()) so an admin password reset can enumerate and destroy the target
// account's live sessions — otherwise an already signed-in tab keeps working with the OLD password.
// Store sessions outside the project dir: OneDrive locks files there and breaks session-file-store's
// atomic rename (EPERM). Override with SESSION_DIR in prod to point at a persistent path.
const SESSION_DIR = process.env.SESSION_DIR || path.join(os.tmpdir(), "kozman-sessions");
const sessionStore = new FileStore({
  path: SESSION_DIR,
  ttl: 60 * 60 * 8,
  retries: 2,
  reapInterval: 60 * 60,
  logFn: () => {}
});
app.use(
  session({
    name: "kozman.sid",
    store: sessionStore,
    secret: process.env.SESSION_SECRET || (isProd ? "" : "kozman-dashboard-dev-session"),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd || String(process.env.COOKIE_SECURE).toLowerCase() === "true",
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);

// ── Dashboard authentication gate (reuses the accounts.json subsystem) ──
// Loads the account fresh each request so disabling / role changes take effect at once.
function requireAccount(req, res, next) {
  const a = req.session?.accountId ? accounts.find((x) => x.id === req.session.accountId) : null;
  if (!a || a.status !== "active") {
    // Do not turn an anonymous refusal into a durable empty session. A stale authenticated identity is
    // still cleared, while a request that never had one remains byte-identical at the session boundary.
    if (req.session?.accountId != null) req.session.accountId = null;
    return res.status(401).json({ error: "Not authenticated. Please sign in.", code: "UNAUTHENTICATED" });
  }
  req.account = a;
  next();
}
// Server-side capability check from the live roles registry (admin / ceo = full access).
function accountCan(account, action) {
  return accountCanFromRoles(account, action, roles);
}

// ── Role RANK hierarchy (operator-defined) ───────────────────────────────────────────────────────
//   admin  >  [ceo = coo = cfo = hr_head = operations]  >  manager  >  senior  >  employee
//
// DELIBERATELY A CODE TABLE, NOT the registry's `rank` field. Settings → Positions exposes a rank
// input (1–20) to every manageRoles holder, so a security decision that read registry rank would let
// a coo re-rank "manager" to 0 and hand every manager reach over the admin account. Rank IS authority
// here, and authority must not be editable by the people it constrains. Registry rank stays what it
// always was — display ordering — and no guard below ever reads it.
//
// An unrecognised key (custom position, deleted role, typo, undefined) resolves to the FLOOR, so it
// outranks nobody and can reach nobody. Every gap in this table fails CLOSED.
const ROLE_RANK = {
  admin: 0, administrator: 0,
  ceo: 1, company_ceo: 1, coo: 1, cfo: 1, hr_head: 1,
  operations: 2, operations_manager: 2, partnerships_operations: 2, staff_oversight: 2,
  manager: 2, crm_executive: 3,
  senior: 3, staff_senior: 3,
  employee: 4, staff_basic: 4, brand_partnerships: 4, business_operations: 4,
  odoo_user: 4, auditor: 4, hr: 4,
  client: 5
};

// UIDs 1726-1728 — stable dashboard-account assignments and local lifecycle/closing records. These
// are application authority inputs, so they never use display names and every writer is audit-backed.
// crm-workflows.json has been READ-ONLY since round 7: the old CRM screen that wrote it is gone. The loader and its
// two readers (projectManagerAccountId, publicEngagement) stay, so a row born in the old CRM keeps its answers.
const CRM_WORKFLOWS_PATH = path.join(DATA_DIR, "crm-workflows.json");
const CLOSINGS_PATH = path.join(DATA_DIR, "monthly-closing-signoffs.json");
const loadArrayStore = (storePath) => {
  if (!fs.existsSync(storePath)) return [];
  const value = JSON.parse(fs.readFileSync(storePath, "utf8"));
  if (!Array.isArray(value)) throw new Error(`${path.basename(storePath)} must contain a JSON array.`);
  return value;
};
let crmWorkflows = loadArrayStore(CRM_WORKFLOWS_PATH);
let closingSignoffs = loadArrayStore(CLOSINGS_PATH);
let closingSignoffSeq = closingSignoffs.reduce((max, row) => Math.max(max, Number(row?.id) || 0), 0);
const crmWorkflowForLead = (leadId) => crmWorkflows.find((row) => Number(row?.leadId) === Number(leadId)) || null;
const projectManagerAccountId = (projectId) => {
  const engagement = engagements.find((row) => Number(row?.projectId) === Number(projectId));
  if (!engagement) return null;
  // New CRM round 4a (C5): a CRM delivery row stores its Project Manager; it has no old-CRM lead to look up.
  if (isCrmDeliveryRow(engagement)) return asPositiveId(engagement.projectManagerAccountId);
  return Number(crmWorkflowForLead(engagement.leadId)?.projectManagerAccountId) || null;
};
// Ticket 1866: the Project Manager who signs a closing, and who receives its notices, comes from the NEW CRM's delivery
// rows (crmPmForClosing), for the month the closing COVERS. The old CRM's crm-workflows.json is absent in production,
// and the legacy rows carry no leadId, so projectManagerAccountId found nobody for them. A CRM delivery row is asked
// about itself only (a partner with two CRM services and two Project Managers stays signable for each); any other
// row about every CRM delivery row, which answers only when exactly one covers that client in that month. null means
// nobody: fail closed.
function closingPmAccountId(projectId, period, companyId) {
  const engagement = engagements.find((row) => Number(row?.projectId) === Number(projectId));
  if (!engagement || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period || ""))) return null;
  const company = asPositiveId(companyId) ?? asPositiveId(engagement.companyId);
  const partnerId = asPositiveId(engagement.clientId);
  if (!company || !partnerId) return null;
  const pm = crmPmForClosing({ deliveryRows: isCrmDeliveryRow(engagement) ? [engagement] : engagements.filter(isCrmDeliveryRow),
    accounts, companyId: company, partnerId, month: period });
  return asPositiveId(pm?.accountId);
}
function assignedAccount(rawId, companyId, capability) {
  const id = Number(rawId); const account = accounts.find((row) => Number(row.id) === id);
  if (!Number.isSafeInteger(id) || !account || account.status !== "active") return { ok: false, error: "The selected assignee must be an active dashboard account." };
  if (!sameCompany(account, companyId)) return { ok: false, error: "The selected assignee must belong to the lead company." };
  if (!accountCan(account, capability)) return { ok: false, error: `The selected assignee does not have ${capability}.` };
  return { ok: true, account };
}
// Role split: who receives a monthly-closing notice besides the Administrator. The same lookup the sign-off
// route uses (projectManagerAccountId), and the account must also be active, in the engagement's company and
// able to sign off. If ANY of that fails the answer is nobody — the notice goes to the Administrator only
// and is never widened to a group. For an old-CRM engagement this is nobody in production (its workflow store is
// absent); a new-CRM delivery row stores its Project Manager (round 4a), so for those it is that account.
function closingNoticeManagerId(projectId, projectCompanyId, period) {
  const managerId = closingPmAccountId(projectId, period, projectCompanyId);
  if (!managerId || !projectCompanyId) return null;
  // The PROJECT's company as Odoo reports it: the fact POST /closing-signoffs checks the signer against. The
  // engagement's stored company can be null (a lead with no company), which would silently skip a PM who can sign.
  const assignee = assignedAccount(managerId, projectCompanyId, "signoffMonthlyClosing");
  return assignee.ok ? Number(assignee.account.id) : null;
}
// Each project's company, read from Odoo in one call. A failed read answers nothing, so the notice goes to the
// Administrator only: never widened.
async function projectCompanies(projectIds) {
  const out = new Map();
  const ids = [...new Set(projectIds.filter(Boolean).map(Number))];
  if (!ids.length) return out;
  try {
    const rows = await executeOdoo("project.project", "read", [ids], { fields: ["company_id"] });
    for (const row of Array.isArray(rows) ? rows : []) out.set(Number(row.id), Array.isArray(row.company_id) ? Number(row.company_id[0]) : null);
  } catch (err) { console.error("closing notice: project company read failed:", err.message); }
  return out;
}
function saveClosingSignoffs() { return writeStoreFile(CLOSINGS_PATH, closingSignoffs, { atomic: true }); }

function localMutationWithAudit(req, { storePath, nextValue, apply, restore, category, message, facts }) {
  const snapshots = workspaceSnapshots([storePath, AUDIT_LOG_PATH]);
  const priorAudit = { entries: auditLog.slice(), seq: auditSeq };
  apply();
  const wrote = writeStoreFile(storePath, nextValue(), { atomic: true });
  if (!wrote) { restore(); return false; }
  const entry = appendAudit(req, category, message, facts);
  if (entry.durable) return true;
  retractAudit(entry); restoreWorkspaceSnapshots(snapshots); restore(); auditLog = priorAudit.entries; auditSeq = priorAudit.seq;
  return false;
}
const RANK_FLOOR = 99;
function securityRank(roleOrAccount) {
  if (roleOrAccount && typeof roleOrAccount === "object") return accountSecurityRank(roleOrAccount);
  const r = ROLE_RANK[String(roleOrAccount || "").trim().toLowerCase()];
  return Number.isFinite(r) ? r : RANK_FLOOR;
}
function accountSecurityRank(account) {
  return securityRankForAccount(account);
}
// The ONE hierarchy predicate. Reset reach, capability granting, role assignment and member removal
// all route through it, so "strictly below" means the same thing everywhere and cannot drift apart.
// Peers are never below each other ⇒ no lateral action is possible anywhere in the model, INCLUDING
// admin→admin. That is the "peers can never reset peers" invariant, enforced structurally rather than
// re-derived per call site (re-deriving is exactly how the account-takeover gap appeared).
function isStrictlyBelow(actorRoleOrAccount, targetRoleOrAccount) {
  return securityRank(targetRoleOrAccount) > securityRank(actorRoleOrAccount);
}
// admin + the five leadership peers are the only ranks that may hand out a capability.
const LEADERSHIP_MAX_RANK = 1;
function canGrantCapabilities(account) {
  return Boolean(account) && accountSecurityRank(account) <= LEADERSHIP_MAX_RANK;
}

// Grantable, OFF-BY-DEFAULT capabilities. These deliberately do NOT go through accountCan: that
// helper short-circuits admin AND ceo to true for every action, which would give the ceo an inherent
// password-reset it must not have ("only admin has it inherently"). Only `admin` is inherent here.
// Everyone else needs an explicit grant — per ROLE (the position carries it) or per USER (this one
// account was granted it individually). Both are checked; either suffices.
const GRANTABLE_CAPABILITIES = ["resetPassword"];
function hasCapability(account, capability) {
  return hasGrantedCapabilityFromRoles(account, capability, roles);
}
// Holding a capability is NOT reach. Reach is always bounded by the HOLDER's own rank, no matter who
// granted it or how — a manager granted reset by a cfo still only reaches below manager, never up to
// the cfo's level. Capability answers "may you at all", rank answers "over whom".
function capabilityReachError(actor, targetRoleKey, capability, whatFailed) {
  if (!hasCapability(actor, capability)) return `You do not have permission to ${whatFailed}.`;
  if (!isStrictlyBelow(actor, targetRoleKey)) return `You can only ${whatFailed} for members below your own level.`;
  return null;
}
// 1841 — ADMINISTRATION IS SCOPED BY COMPANY AS WELL AS BY RANK. Every member-management check said "strictly below
// you" and none said "in your company", so a leadership account of one company could rename, re-link, reset or
// delete a member of the other. The scope is the account directory's own (GET /accounts): an account with a company
// administers only accounts of that company; the exact Administrator every account, as before; an account with no
// company as before (the directory shows it every row). POST /invites and PUT's companyId branch keep their own
// own-company rule; POST /accounts/:id/status is the Administrator's alone.
const MEMBER_COMPANY_ERROR = "You can only manage accounts in your own company.";
function memberOutsideCompany(actor, target) {
  if (isExactAdministrator(actor)) return false;
  const mine = accountCompanyId(actor);
  return mine !== null && accountCompanyId(target) !== mine;
}

// ── Privilege-grant boundary (account-takeover CLASS) ────────────────────────────────────────────
// EVERY endpoint that writes an account's roleKey from request input is a privilege-granting endpoint
// and needs the SAME boundary. Hardening one of them is not enough and has already failed once: an
// inner check was added to PUT /accounts/:id, and the identical takeover was then reproduced through
// POST /invites, which wrote roleKey verbatim. These helpers exist so a role-writer inherits the
// boundary by calling ONE function instead of each site re-deriving it — re-deriving is how the gap
// appeared. If you add a new role-writer, call roleGrantError() from it.
//
// The all-access set MUST mirror accountCan's short-circuit above; it lives here so the two cannot
// drift. Checking the literal string "admin" is not enough — "ceo" is equally all-access, and an
// earlier version of this guard missed it, letting a coo grant "ceo" and get full access anyway.
const ALL_ACCESS_ROLE_KEYS = ["admin", "ceo"];
const isAllAccessRoleKey = (key) => ALL_ACCESS_ROLE_KEYS.includes(String(key || "").trim().toLowerCase());

// Resolve requested input to a KNOWN registry key, case-insensitively. Returns null for anything
// unknown, so a role write can only ever store a real position: capability-based validation rather
// than string matching. This is what rejects "Admin"/"ADMIN" case variants and garbage values instead
// of writing them onto the account verbatim.
function resolveRoleKey(input) {
  const want = String(input || "").trim().toLowerCase();
  if (!want) return null;
  // Role split: a position row is NOT a role name. Accepting its key here let a member manager set an account's
  // roleKey to, say, the Managing Partner position: that key has no rank (so every rank bound passed) and the
  // account resolved through the position's list. Positions are assigned only by positionKeyForAccount.
  const known = roles.find((r) => r && !(r.positionOf && typeof r.positionOf === "object") && String(r.key).toLowerCase() === want);
  return known ? known.key : null;
}

// The single grant boundary. Returns an error string, or null when the grant is permitted.
// `currentRoleKey` is the target's EXISTING role: revoking all-access is as sensitive as granting it.
// Capabilities that act ONLY on the holder's own work and confer no authority over anyone else.
// The subset bound below ignores these; everything else counts as authority-bearing. The list is
// deliberately a carve-OUT rather than an opt-in, so a capability introduced later is bounded from
// the day it exists instead of the day someone remembers to add it.
// completeOwnTask is the only one today: "may complete tasks assigned to me" cannot be borrowed
// through a puppet to reach anybody else.
const SELF_SCOPED_ACTIONS = ["completeOwnTask"];

// RANK IS NOT A CAPABILITY SUPERSET. Ranking a roleKey writer bounds WHO you may outrank, not WHAT
// the position you hand out can do — and those are independent axes here by design: manager (rank 2)
// legitimately holds assignEmployees while hr_head (rank 1) does not. So the rank bound alone let a
// caller mint an account MORE CAPABLE THAN THEMSELVES and then act through it. That is how the
// owner→approve chain reopened after R3: no capability was ever granted, so R3's grant bound never
// ran — hr_head simply invited a puppet `manager`, which already holds assignEmployees.
// The bound: the position you put someone into may not carry an authority capability you lack.
// It generalises R3's rule ("you can't grant what you don't hold") from GRANTING to CREATING.
function capabilitySubsetError(actor, requestedRoleKey) {
  const role = roles.find((r) => r.key === requestedRoleKey);
  const missing = (role?.actions || [])
    .filter((a) => !SELF_SCOPED_ACTIONS.includes(a))
    .filter((a) => !accountCan(actor, a));
  if (!missing.length) return null;
  return `You can't place an account in a position that holds capabilities you don't have yourself (${missing.join(", ")}).`;
}

function roleGrantError(actor, requestedRoleKey, currentRoleKey) {
  if (!accountCan(actor, "manageMembers")) return "You do not have permission to manage members.";
  const resolved = resolveRoleKey(requestedRoleKey);
  if (!resolved) return "Unknown position.";
  if ((isAllAccessRoleKey(resolved) || isAllAccessRoleKey(currentRoleKey)) && actor?.roleKey !== "admin") {
    return "Only an administrator can grant or remove all-access positions.";
  }
  // Rank bound. The all-access rule above only protects admin/ceo, which left a lateral climb wide
  // open: `operations` holds manageMembers but NOT manageRoles, and "coo" is neither all-access nor
  // above it in that rule — so operations could set its own roleKey to coo and walk into role-registry
  // editing without an admin ever being involved. Assignment is therefore bounded the same way every
  // other hierarchical action is: STRICTLY BELOW your own rank, on BOTH ends. You may not hand out a
  // position at or above your own level, and you may not re-position someone at or above your own
  // level. Admin is exempt (rank 0 has nothing above it) and remains the only route to a peer-level
  // or all-access position. `currentRoleKey` is undefined for a brand-new invite ⇒ floor rank ⇒ the
  // second test passes, so inviting is bounded by the requested position alone.
  if (actor?.roleKey !== "admin") {
    if (!isStrictlyBelow(actor, resolved)) return "You can only assign positions below your own level.";
    if (currentRoleKey && !isStrictlyBelow(actor, currentRoleKey)) return "You can only change the position of members below your own level.";
    // The capability axis, checked alongside the rank axis because neither implies the other. Runs
    // for every roleKey writer that calls this function, which is the point: the puppet chain used
    // POST /invites, but PUT /accounts/:id could re-position an existing account exactly the same way.
    const subsetError = capabilitySubsetError(actor, resolved);
    if (subsetError) return subsetError;
  }
  return null;
}

// The capability-grant bound for the ROLE REGISTRY: you cannot hand out what you do not hold, and
// you cannot hand anything to yourself. Sibling of capabilityGrantError below, which bounds the
// per-USER half of the same model (account.capabilities); this one bounds the per-POSITION half
// (role.actions). Both exist because a capability can be granted either way.
//
// Every /roles writer must call this. The registry previously bounded exactly two capabilities —
// manageRoles (admin-only) and the GRANTABLE_CAPABILITIES whitelist, which holds only resetPassword.
// Everything else, assignEmployees included, could be added to any position by any manageRoles
// holder, including their OWN position. That reopened the owner→approve chain through a side door:
// hr_head holds manageRoles and approveTaskCompletion but not assignEmployees, so it could
// PUT /roles/hr_head to grant itself assignEmployees, then set itself project owner and satisfy the
// separation-of-duties exemption on its own work. Gating the endpoints while leaving the capability
// that gates them self-grantable is not a boundary.
//
// Stated as a class rather than a list of capabilities, so a capability added later is bounded the
// day it is introduced rather than the day someone notices it isn't:
//   1. REMOVALS AND NO-OPS ARE NOT GRANTS. De-escalation stays open, and a re-save that changes
//      nothing must not 403 — otherwise ordinary page/label edits break.
//   2. YOU CANNOT ADD TO YOUR OWN POSITION. Even a capability you legitimately hold: adding it to
//      the position you occupy raises your own standing and every peer's, permanently. (admin and
//      ceo positions are `locked` and rejected before this, so this never blocks them.)
//   3. YOU CANNOT GRANT WHAT YOU DO NOT HOLD, judged by accountCan — the same function that decides
//      whether the caller could USE the capability. admin/ceo short-circuit to true, so they still
//      configure any position freely.
// This is additive: the manageRoles and GRANTABLE_CAPABILITIES rules keep their own specific errors.
function roleActionGrantError(actor, targetRoleKey, nextActions, currentActions) {
  const current = Array.isArray(currentActions) ? currentActions.map(String) : [];
  const next = Array.isArray(nextActions) ? nextActions.map(String) : [];
  const added = next.filter((a) => !current.includes(a));
  const removed = current.filter((a) => !next.includes(a));
  const norm = (k) => String(k || "").trim().toLowerCase();
  const ownRole = Boolean(norm(actor?.roleKey)) && norm(actor?.roleKey) === norm(targetRoleKey);
  // RANK BOUND ON EVERY MODIFICATION, REMOVALS INCLUDED. Bounding only additions left a lateral
  // attack: hr_head could strip a rank-1 PEER (coo) of every capability in a single call. That gains
  // the caller nothing, which is why an additions-only rule missed it, but it breaks the same
  // no-lateral-action invariant the account writers enforce, and it is a denial/persistence tool.
  // Editing your OWN position is exempt here so de-escalation stays possible; adding to it is
  // refused just below regardless.
  if (!ownRole && actor?.roleKey !== "admin" && (added.length || removed.length)) {
    if (!isStrictlyBelow(actor, targetRoleKey)) {
      return "You can only change the capabilities of positions below your own level.";
    }
  }
  if (!added.length) return null;
  if (ownRole) {
    return "You can't add capabilities to your own position.";
  }
  const missing = added.filter((a) => !accountCan(actor, a));
  if (missing.length) return `You can't grant a capability you don't hold yourself (${missing.join(", ")}).`;
  return null;
}

// Granting an off-by-default capability to another account. Three bounds, all required:
//   1. only admin + leadership may grant at all;
//   2. only STRICTLY BELOW the granter — never a peer, never upward;
//   3. only capabilities on the grantable whitelist (an unknown string is rejected, not stored).
// What is deliberately NOT bounded here is the grantee's REACH. Reach is evaluated at USE time
// against the GRANTEE's own rank (capabilityReachError), never against the granter's — so a cfo
// granting reset to a manager gives that manager reach over senior/employee only, never over the
// cfo's own peers. A grant can therefore never widen anyone's reach beyond their own level, which is
// the property that makes granting safe to delegate at all.
// A no-op write (the field present but unchanged) is allowed so the UI can always send it.
function capabilityGrantError(actor, target, requested) {
  const list = Array.isArray(requested) ? requested.map((c) => String(c || "").trim()).filter(Boolean) : [];
  const unknown = list.filter((c) => !GRANTABLE_CAPABILITIES.includes(c));
  if (unknown.length) return `Unknown capability: ${unknown[0]}.`;
  const current = Array.isArray(target?.capabilities) ? target.capabilities : [];
  const changed = list.filter((c) => !current.includes(c)).concat(current.filter((c) => !list.includes(c)));
  if (!changed.length) return null;
  if (!canGrantCapabilities(actor)) return "You do not have permission to grant capabilities.";
  if (!isStrictlyBelow(actor, target)) return "You can only grant capabilities to members below your own level.";
  return null;
}

// The org must always keep at least one active admin. DELETE /accounts guards this, but a role change
// reaches the same end state by demoting the last one — so every role-writer checks it too.
function wouldRemoveLastAdmin(target, nextRoleKey) {
  if (!target || target.roleKey !== "admin" || target.status !== "active") return false;
  if (String(nextRoleKey || "").trim().toLowerCase() === "admin") return false;
  return accounts.filter((x) => x.roleKey === "admin" && x.status === "active").length <= 1;
}

// Public auth endpoints under /integrations that must NOT require a session.
const PUBLIC_INTEGRATION_PATHS = new Set([
  "/integrations/odoo/signin",
  "/integrations/odoo/me",
  "/integrations/odoo/signout",
  "/integrations/odoo/password-reset/request"
]);
const PUBLIC_INTEGRATION_RE = [
  /^\/integrations\/odoo\/invites\/[^/]+$/,            // GET validate invite
  /^\/integrations\/odoo\/invites\/[^/]+\/complete$/,  // POST complete signup
  /^\/integrations\/odoo\/password-reset\/[^/]+$/      // GET validate reset token
];
// Shared with the runtime route-authority classifier below. This is the authentication layer's real
// bypass decision, not a second list copied for UID 1620.
function isPublicIntegrationPath(fullPath) {
  return PUBLIC_INTEGRATION_PATHS.has(fullPath) || PUBLIC_INTEGRATION_RE.some((re) => re.test(fullPath));
}
// Privileged mutations. Each entry names the ONE capability that route answers to — they used to all
// require `manageRoles`, which conflated two different authorities: managing MEMBERS (who is on the
// team, what position they hold) and managing the ROLE REGISTRY itself (what a position may do).
// Folding them together is what produced button-visible-but-403: OrgView showed member controls to
// cfo/operations, who legitimately manage members but must never edit the registry. They are now
// separate capabilities, and the UI gates on the same ones (src/lib/permissions.js).
const MEMBER_MGMT_ERROR = "You do not have permission to manage members.";
const ROLE_REGISTRY_ERROR = "You do not have permission to manage roles & positions.";
const SERVICE_TEMPLATE_ERROR = "You do not have permission to manage service templates.";
const STAGE_PHASE_AUTHORITY_ERROR = "You do not have permission to change which stages are visible to clients. Ask an administrator.";
// AUD-T1-01 — the phase authority gate lives in rejectUnlessMayChangePhaseEffect (below, next to
// resolveStagePhaseByName). An earlier field-level version compared the SUPPLIED phase map to the STORED
// one; it was walked past twice, because a template edit can change the effective phase set without
// touching the map at all. It is deleted rather than left beside its replacement, so there is one answer
// to "may this caller change what a client sees" and not two that can drift.
const RESET_ERROR = "You do not have permission to reset passwords.";
const CLIENT_CONTACTS_ERROR = "You do not have permission to manage client contacts.";
function accountHasNamedCapability(account, capability) {
  return accountHasNamedCapabilityFromRoles(account, capability, roles);
}
// UID 1620 — this registry is the sole constructor and authenticator for route-authority boundaries.
// Its private WeakMap lives in route-authority-policy.mjs, so an ordinary function cannot qualify by
// copying a name, property, or exported symbol.
const routeAuthorityRegistry = createRouteAuthorityRegistry({ rolesProvider: () => roles });
function capabilityMatcher(method, re, capability, error) {
  // Defence-in-depth entries contain data only. The middleware below evaluates the named capability
  // through the same capability primitive as the route wrapper; callers cannot supply a check closure.
  return Object.freeze({ method, re, capability, error });
}
const ADMIN_INTEGRATION_MATCHERS = [
  capabilityMatcher("POST", /^\/integrations\/odoo\/invites$/, "manageMembers", MEMBER_MGMT_ERROR),
  capabilityMatcher("PUT", /^\/integrations\/odoo\/accounts\/[^/]+$/, "manageMembers", MEMBER_MGMT_ERROR),
  // DELETE /accounts/:id had NO outer entry at all — its only gate was a hardcoded role list inside the
  // handler, a seventh authority that disagreed with the other six (it admitted odoo_admin, which the
  // UI gate did not). Listed here so every member-mutating route sits behind the same capability.
  capabilityMatcher("DELETE", /^\/integrations\/odoo\/accounts\/[^/]+$/, "manageMembers", MEMBER_MGMT_ERROR),
  // The handler's own roleKey === "admin" check is what actually guarantees this route, NOT this
  // entry. An earlier comment here claimed the matcher made it "unreachable without manageRoles";
  // that was false and an audit disproved it — a trailing-slash path routed to the handler while this
  // regex failed to match, so the matcher was bypassed and only the inner check held. The entry is now
  // a genuine outer layer (guardPath normalizes before testing), but it is defence in depth, not the
  // guarantee. Treat every matcher entry that way: the handler is the boundary.
  capabilityMatcher("POST", /^\/integrations\/odoo\/accounts\/[^/]+\/reset-password(?:-link)?$/, "resetPassword", RESET_ERROR),
  capabilityMatcher("POST", /^\/integrations\/odoo\/roles$/, "manageRoles", ROLE_REGISTRY_ERROR),
  capabilityMatcher("PUT", /^\/integrations\/odoo\/roles\/[^/]+$/, "manageRoles", ROLE_REGISTRY_ERROR),
  capabilityMatcher("DELETE", /^\/integrations\/odoo\/roles\/[^/]+$/, "manageRoles", ROLE_REGISTRY_ERROR),
  // AUD-T1-01 (R-1a) — the SERVICE TEMPLATE family. T1.4b made `stagePhases` on these templates an
  // AUTHORIZATION input: it decides which stages are client-facing, and therefore what an external party
  // may read and write. The family had NO entry here, and staffScopeDeny returns early on non-GET
  // (":Stage 1 = reads only"), so a zero-capability `employee` could PUT a template reclassifying the
  // firm's internal stages as "collection" — converting internal work into client-readable AND
  // client-writable content for every tenant using that template.
  //
  // All THREE mutating members are listed, not just the reported PUT: POST creates a template with an
  // attacker-chosen phase map, and DELETE removes the declaration that keeps a stage internal (an
  // undeclared stage is unresolved, and R-1b makes unresolved fail closed — but the deletion is still a
  // privileged act on an authorization input). Gating one member of a family is how the last two BLOCKs
  // on this workstream happened.
  //
  // The gate is TWO-TIER, and deliberately not one blanket capability:
  //
  //   · createEngagement gates the FAMILY (addLead until R-5; round 7 retired addLead, and the Settings → Services
  //     editor now renders for the exact Administrator only), so this closes the reported hole — a
  //     zero-capability `employee` (also senior/cfo/auditor/hr/odoo_user) can no longer touch a
  //     template — WITHOUT locking out the manager and operations roles who legitimately edit service
  //     checklists today. Gating the family on a capability the UI does not use would 403 a control the
  //     operator can still see and click, which is the same defect class as an over-tight fix on T1.3.
  //
  //   · manageRoles gates the PHASE MAP specifically, inside the handlers (requireStagePhaseAuthority).
  //     `stagePhases` is the only part of a template that is an AUTHORIZATION input — it decides which
  //     stages an external party may read and write. Editing a checklist is project configuration;
  //     reclassifying a stage as client-facing is a disclosure decision, and belongs with the capability
  //     that already governs firm-wide permission edits.
  //
  // So the invariant holds at the field that carries it, and the family gate is the outer layer.
  capabilityMatcher("POST", /^\/integrations\/odoo\/services$/, "createEngagement", SERVICE_TEMPLATE_ERROR),
  capabilityMatcher("PUT", /^\/integrations\/odoo\/services\/[^/]+$/, "createEngagement", SERVICE_TEMPLATE_ERROR),
  capabilityMatcher("DELETE", /^\/integrations\/odoo\/services\/[^/]+$/, "createEngagement", SERVICE_TEMPLATE_ERROR),
  // THE FOURTH member — missed by the first remediation, which claimed the family was "all three".
  // `archived` gates whether a template's declarations count at all (resolveStagePhaseByName skips
  // archived templates), so this route decides what a client may read just as surely as the map does.
  capabilityMatcher("PATCH", /^\/integrations\/odoo\/services\/[^/]+\/archive$/, "createEngagement", SERVICE_TEMPLATE_ERROR)
];

// UID 1450 — the report-only router audit, registered BEFORE the auth gates so it observes every
// mutating request including the ones an upstream gate refuses. It is inert in report mode: it never
// writes a response and always calls next(). Defined at the END of this file, next to the route
// authority table; hoisting is what allows the two to sit apart.
app.use(routeAuthorityAudit);

// Authenticate every data route. Browser-side canAccessPage/canPerform only hides
// UI; THIS is the enforced security boundary.
const PROTECTED_PREFIXES = ["/dashboard", "/nexora-ai", "/insights", "/emails"];
for (const prefix of PROTECTED_PREFIXES) app.use(prefix, requireAccount);
app.use("/integrations", (req, res, next) => {
  // Inside a mounted middleware Express strips the mount prefix from req.path,
  // so reconstruct the full path for matching.
  const p = req.baseUrl + req.path;
  if (isPublicIntegrationPath(p)) return next();
  return requireAccount(req, res, next);
});
// Express 5 routes LOOSELY by default: strict routing is OFF and matching is case-INSENSITIVE, so
// "/accounts/3/" and "/Accounts/3" both reach the "/accounts/:id" handler. Testing a $-anchored,
// case-sensitive regex against the RAW path therefore lets a request ROUTE while the guard FAILS to
// match — a fail-OPEN disagreement between the router and the gate. That was a live account-takeover:
// a manager sent PUT /accounts/<self>/ {roleKey:"admin"}, got 200, and became admin. Normalize the
// path the way the router sees it so the matcher and the router cannot disagree about what a path is.
// (Normalizing here rather than app.set("strict routing") deliberately: this changes only the guard,
// never how anything routes, so it cannot regress unrelated endpoints.)
function guardPath(req) {
  return (req.baseUrl + req.path).replace(/\/+$/, "").toLowerCase() || "/";
}
app.use("/integrations", (req, res, next) => {
  const p = guardPath(req);
  const matched = ADMIN_INTEGRATION_MATCHERS.find((m) => m.method === req.method && m.re.test(p));
  if (matched && !accountHasNamedCapability(req.account, matched.capability)) {
    return res.status(403).json({ error: matched.error });
  }
  next();
});

// ── Client-role DEFAULT DENY (Wave 2) ────────────────────────────────────────────────────────
// Authorization here was opt-in per handler: requireAccount proves WHO the caller is, then each of
// the 76 routes was trusted to police itself — and only a handful ever did. That is the root cause
// of this whole leak class (Wave 1 closed three, the audit immediately found more). Invert it: for a
// CLIENT-role caller, everything under /integrations and the protected prefixes is DENIED unless
// explicitly listed here. A newly added endpoint is therefore closed by default, not open by default.
// Routes on this list still do their own per-record ownership check — the list grants reachability,
// not data; it is deliberately short and every entry names where its real check lives.
const CLIENT_ALLOWED_ROUTES = [
  { method: "GET",  re: /^\/integrations\/odoo\/me$/ },                               // own session
  { method: "POST", re: /^\/integrations\/odoo\/signout$/ },                          // own session
  { method: "GET",  re: /^\/integrations\/odoo\/data$/ },                             // withheld/empty payload (Wave 1 Fix B)
  { method: "GET",  re: /^\/integrations\/odoo\/engagements$/ },                      // scoped to caller's client (Wave 2 Leak 2)
  { method: "GET",  re: /^\/integrations\/odoo\/tasks\/\d+\/evidence$/ },             // callerMayAccessTask (Wave 2 Leak 1)
  { method: "GET",  re: /^\/integrations\/odoo\/attachments\/\d+\/download$/ },       // callerMayDownloadAttachment (Wave 1 Fix A)
  { method: "POST", re: /^\/integrations\/odoo\/tasks\/\d+\/(attachment|message|submit-completion)$/ }, // rejectUnlessActorMayWriteTask
  // F2 — a client may remove a document, but only one THEY uploaded (marker recorded at upload) and only
  // while the task is still open. Both conditions are enforced in the handler; this entry only makes the
  // route reachable at all. Task completion uses the explicit submit-completion entry above and remains
  // subject to rejectUnlessActorMayWriteTask plus the evidence gate before any effect.
  { method: "DELETE", re: /^\/integrations\/odoo\/attachments\/\d+$/ },
];
function clientDefaultDeny(req, res, next) {
  if (req.account?.roleKey !== "client") return next(); // staff unaffected
  const p = req.baseUrl + req.path;
  if (CLIENT_ALLOWED_ROUTES.some((m) => m.method === req.method && m.re.test(p))) return next();
  return res.status(403).json({ error: "Not available for client accounts.", code: "CLIENT_FORBIDDEN" });
}
app.use("/integrations", clientDefaultDeny);
for (const prefix of PROTECTED_PREFIXES) app.use(prefix, clientDefaultDeny);

// ── STAFF READ SCOPE — DEFAULT DENY (RBAC Stage 1) ───────────────────────────────────────────────
// The same inversion as clientDefaultDeny above, one axis over: that one asks "are you a client",
// this one asks "are you firm-wide". Built as ONE allowlist rather than per-handler `if (scoped)`
// checks on purpose — a per-handler gate is what produced the live account takeover, where a
// trailing-slash variant routed to a handler while its $-anchored regex failed to match and the guard
// fell OPEN. An allowlist inverts that failure: an unmatched path variant is simply not on the list,
// so it 403s. Note clientDefaultDeny tests the RAW path while the admin matcher normalizes; that
// asymmetry is survivable only because both are deny-by-default. This one normalizes via guardPath
// anyway, so the router and the gate cannot disagree about what a path is.
//
// GET ONLY. Stage 1 is visibility; the mutation routes keep their existing capability gates and gain
// no scope check here. That is a REAL hole — a capability holder can still ACT on any task in the firm
// (e.g. PATCH /tasks/:id/assign) — and it is deliberately Stage 2's first item, not silently fixed
// here, because widening this commit past reads would blur the stage boundary and the audit surface.
const STAFF_READ_ALLOWED = [
  // SAFE — carry no project/task/client-scoped rows at all.
  { re: /^\/integrations\/odoo\/me$/ },
  { re: /^\/integrations\/odoo\/status$/ },
  { re: /^\/integrations\/odoo\/roles$/ },
  { re: /^\/integrations\/odoo\/services$/ },
  { re: /^\/integrations\/odoo\/named-templates$/ },
  { re: /^\/integrations\/odoo\/email-config$/ },
  { re: /^\/integrations\/odoo\/invites\/[^/]+$/ },
  { re: /^\/emails\/live$/ },                                              // the caller's own mailbox
  // New CRM (rounds 1a, 1b): each of these handlers scopes to the caller's company before returning a row,
  // or returns firm-wide data that carries no client row (services = templates; exchange-rate).
  { re: /^\/integrations\/crm\/(?:clients|clients\/search|clients\/lookup|client-handlers|opportunities|services|exchange-rate)$/ },
  // New CRM (rounds 2, 3): the engagement list, the handover queue and Workload scope to the caller's company too.
  { re: /^\/integrations\/crm\/(?:engagements|handovers|workload)$/ },
  // New CRM (round 4b): the handover's partner picker (G10) answers 404 unless the engagement is in the caller's company.
  { re: /^\/integrations\/crm\/handovers\/[1-9][0-9]*\/partner-candidates$/ },
  // New CRM (rounds 5, 6): Today and Reports compute from the caller's company's records only. The renewal
  // settings read is deliberately NOT here: it is a Settings read, and scoped staff get SCOPE_FORBIDDEN for it.
  { re: /^\/integrations\/crm\/(?:today|reports)$/ },
  // SCOPED — the handler intersects rows with the caller's visible project set. Each of these is
  // listed here ONLY because the scoping exists; do not add a route to this list before scoping it.
  { re: /^\/integrations\/odoo\/data$/ },                                  // visibleProjectIds + visibleClients
  // Moved out of the SAFE group above by Stage 1.1: it is NOT free of client-scoped data. publicAccount
  // ships clientId and a resolved client company NAME, so the roster was a client oracle. The handler
  // now withholds those two fields from non-firm-wide callers.
  { re: /^\/integrations\/odoo\/accounts$/ },                              // client fields withheld
  // T1.3: manageMembers-gated IN THE HANDLER (like /accounts). It carries client company names, so it is
  // NOT safe-by-shape — but the outer gate must let it REACH the handler, or every non-admin
  // manageMembers holder (ceo/coo/cfo/operations/hr_head) is 403'd here before the handler's authority
  // check runs, locking a legitimate provisioner out of the client-company picker. accountCan(manageMembers)
  // is the authorization; a non-provisioner (senior/employee) still gets 403, from the handler.
  { re: /^\/integrations\/odoo\/client-companies$/ },                      // handler gates on manageMembers
  { re: /^\/integrations\/odoo\/task-approvals$/ },                        // resolved task → project
  { re: /^\/integrations\/odoo\/notifications$/ },                         // project/client axis
  { re: /^\/integrations\/odoo\/admin\/test-artifacts$/ },                // Administrator-only handler
  { re: /^\/dashboard\/kpis$/ },                                           // aggregates over the scope
  { re: /^\/integrations\/odoo\/audit-log$/ },                             // firm-wide roles + own events
  { re: /^\/integrations\/odoo\/tasks\/\d+\/evidence$/ },                  // callerMayAccessTask
  { re: /^\/integrations\/odoo\/attachments\/\d+\/download$/ },            // callerMayDownloadAttachment
  { re: /^\/integrations\/odoo\/client-contacts$/ },                       // scoped to the caller's clients
  { re: /^\/integrations\/odoo\/engagements$/ },                           // scoped to the caller's clients
  { re: /^\/integrations\/odoo\/closing-signoffs$/ },                      // same-company signer/PM rows only
  { re: /^\/integrations\/odoo\/automations$/ }                            // rules yes, firm-wide counts stripped
  ,{ re: /^\/integrations\/odoo\/personal-tasks$/ }                        // private rows are filtered by account id
  ,{ re: /^\/integrations\/odoo\/support\/(recipients|tickets)(\/[^/]+)?(\/status|\/messages|\/attachments\/[^/]+)?$/ }
  // These last three were excluded in the first cut on the reasoning that "neither is reachable from
  // the pages a scoped role can open". That reasoning was ASSERTED, not measured, and it was wrong on
  // all three: Contacts is granted before any role check (permissions.js), Closings is granted to
  // manager and senior, and loadAutomations/loadEngagements fire on MOUNT for every role regardless of
  // page access. Denying them did not fail closed in any useful sense — it produced silently empty
  // screens with the error swallowed by `catch { /* ignore */ }`.
  //
  // The rule that replaces the bad assumption: a route may only be left off this list if it has been
  // MEASURED never to be fetched by a scoped role. Enumerate the mount and page-open fetches in
  // src/App.jsx before excluding anything — an unreachable-by-inspection claim is not evidence.
];
// ── STAFF WRITE SCOPE — DEFAULT DENY, DERIVED FROM THE DECLARATIONS ────────────────────────────────
//
// WHY THIS IS NOT A BETTER WALKER. A guarded-route list was replaced by a parser; the parser missed a
// form. The parser was replaced by asking the router; the router walk missed a different form, and its
// own traversal control tested four shapes and not that one. An unguarded Settings route injected in the
// missed form was absent from both views of the route dump, the boot census printed "undeclared 0", the
// guarded-set suite reported green — and a non-Administrator POSTed it and received the mail host. A
// fourth enumerator would miss a fifth form, so this does not enumerate what to guard. It refuses any
// write that does not land on a route somebody DECLARED.
//
// WHY ASKING THE ROUTER IS SAFE HERE WHEN IT FAILED AS AN ENUMERATOR. The route dump asked an OPEN
// question — "which routes exist?" — by reading each layer's recorded path and methods, and to answer it
// had to understand every way a route can be registered. Each form it did not understand (path-mounted
// middleware, chained definitions, array paths, RegExp paths, mounted sub-routers) was a route it never
// listed, and a route nobody listed was one nobody guarded: a miss meant ALLOWED. This asks a CLOSED one,
// per request — "will the router dispatch THIS request to the one registration of a DECLARED route?" — using
// the router's own two tests, in its own order. A form it cannot represent as a declared key cannot answer
// yes: middleware, sub-routers and sub-apps are not top-level route layers (no answer), and an array,
// a RegExp or a route.all() registration is not a declared key (no match). A miss means DENIED. It does not need to
// understand a form in order to refuse it — that is the difference.
//
// WHAT IT DOES NOT COVER — THE RECORDED GAP. The question is about the ROUTE the router will reach. A
// MIDDLEWARE registered on an already-declared path runs before that route and can answer the request
// itself; this check sees the declared route and lets the request through. See the branch record,
// "The gap: middleware on an already-declared path". It is NOT covered here.
//
// WHY THE REGISTRY'S OWN WRAPPING DOES NOT ALREADY COVER IT. The route-authority registry wraps every
// DECLARED mutating route in an authority boundary, and the census reports 71 declared / 0 undeclared.
// But that census is computed from the same walk that provably missed the injected route, so a route in
// an unseen form is absent from its numerator AND its denominator — "undeclared 0" is exactly what it
// printed while the hole was open. A completeness claim computed from an enumeration cannot certify it.
//
// WHY DERIVED AND NOT HAND-WRITTEN. 56 of the 71 mutating routes are reachable by at least one scoped role
// template today, and 29 of the ambiguous ones are refused only by a capability the operator can grant
// from Settings. A hand-written path list pinned to today's reachability would silently freeze every
// future grant. Here every declared route keeps its own gate — for every role, now and after any grant —
// and only an undeclared write is refused.
// WHICH REQUESTS ARE WRITES. The SAFE methods are the short, known list, and EVERY other method is a write.
// The write methods are deliberately NOT enumerated: this used to be a set of four (POST, PUT, PATCH, DELETE),
// and Node delivers 35 methods, all of which Express 5 will route. A route registered with app.search() — or
// any of the other verbs — never entered the write check and, for scoped staff, fell through the line that
// exists for HEAD and OPTIONS; an audit measured a planted SEARCH handler returning the mail host at 200.
// The next verb nobody listed would have been the next leak, so the list that can be wrong is not kept.
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const isWriteMethod = (method) => !READ_METHODS.has(method);
function landsOnDeclaredWrite(req) {
  // The FULL path: staffScopeDeny is mounted at a prefix, so req.path has had it stripped, while the
  // router's top-level layers match the whole URL.
  const router = app.router || app._router;
  const urlPath = req.baseUrl + req.path;
  let route = null;
  for (const layer of router.stack) {
    // The router's OWN two tests, in the router's own order: route._handlesMethod() — what the router calls,
    // and which, unlike reading route.methods, counts app.route(path).all() — and layer.match(), Express's own path
    // matching (case, trailing slashes and parameters behave exactly as they will when it routes).
    if (!layer.route || !layer.route._handlesMethod(req.method)) continue;
    let hit = false;
    try { hit = layer.match(urlPath); } catch { hit = false; }
    if (hit) { route = layer.route; break; }
  }
  if (!route) return false;                           // no route layer: middleware, a sub-router, a sub-app
  if (route.methods._all) return false;               // app.route(path).all() answers every method, declares none
  if (typeof route.path !== "string") return false;   // an array or RegExp path: no declared key names it — and
                                                      // a one-element array would stringify to one that does
  if (!Object.prototype.hasOwnProperty.call(ROUTE_AUTHORITY, `${req.method} ${route.path}`)) return false;
  // Exactly ONE registration of that key. With two, in either order, the declaration cannot say which
  // handler it describes, and the router runs whichever came first. Refuse both rather than guess; the
  // boot census names every duplicate.
  let registrations = 0;
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === route.path && layer.route._handlesMethod(req.method)) registrations += 1;
  }
  return registrations === 1;
}
function staffScopeDeny(req, res, next) {
  const role = String(req.account?.roleKey || "");
  const firmWide = Boolean(role) && role !== "client" && isFirmWideRole(req.account);
  if (isWriteMethod(req.method) && !firmWide) {
    // This line used to read "if not GET, continue" — writes had no backstop at all. A declared write
    // passes and is decided by its own authority boundary exactly as before; any other write is refused.
    // EVERY caller but a firm-wide account: scoped staff, clients, AND callers with no account. On a
    // public path (sign-in, reset, invite) requireAccount is skipped, so nobody there has an account — a
    // signed-in member of staff included — and an undeclared write under a public path PATTERN reached
    // everyone until this applied to them too. Clients pass clientDefaultDeny's list above first; a
    // registration shadowing one of their allowed routes reached them the same way.
    if (landsOnDeclaredWrite(req)) return next();
    return res.status(403).json({ error: "Not available for your position.", code: "SCOPE_FORBIDDEN_WRITE" });
  }
  if (!role || role === "client") return next();   // reads: unauthenticated public paths, and clients (above)
  if (firmWide) return next();                     // exact Administrator or a separately granted firm-wide capability
  // What is left is GET, HEAD and OPTIONS. OPTIONS carries no work: the CORS preflight answers it before this
  // layer, with no data. HEAD gets the GET's check, because Express RUNS the GET handler for a HEAD request —
  // only the headers come back, but a HEAD that skipped this check ran a handler the GET would be refused.
  if (req.method === "OPTIONS") return next();
  const p = guardPath(req);
  if (STAFF_READ_ALLOWED.some((m) => m.re.test(p))) return next();
  return res.status(403).json({ error: "Not available for your position.", code: "SCOPE_FORBIDDEN" });
}
app.use("/integrations", staffScopeDeny);
for (const prefix of PROTECTED_PREFIXES) app.use(prefix, staffScopeDeny);

// UID 1722 — page capabilities are server boundaries too. Hiding a navigation item is not enough:
// direct API calls to the page's route family must be refused before any route-local effect.
const FEATURE_ROUTE_CAPABILITIES = Object.freeze([
  { re: /^\/integrations\/odoo\/personal-tasks(?:\/|$)/, capability: "viewPersonalTodo" },
  { re: /^\/integrations\/odoo\/support(?:\/|$)/, capability: "viewSupportCenter" },
  { re: /^\/integrations\/odoo\/client-contacts(?:\/|$)/, capability: "viewClientContacts" },
  { re: /^\/integrations\/odoo\/closing-signoffs(?:\/|$)/, capability: "viewClosings" },
  { re: /^\/integrations\/odoo\/(?:tasks|projects|attachments)(?:\/|$)/, capability: "viewProjects" },
]);
app.use("/integrations", (req, res, next) => {
  const pathValue = guardPath(req);
  const rule = FEATURE_ROUTE_CAPABILITIES.find((item) => item.re.test(pathValue));
  const clientPortalTaskWrite = req.account?.roleKey === "client" && accountCan(req.account, "viewPortal")
    && req.method === "POST" && /^\/integrations\/odoo\/tasks\/\d+\/(?:message|attachment|submit-completion)$/.test(pathValue);
  if (rule && !clientPortalTaskWrite && !accountCan(req.account, rule.capability)) {
    res.status(403).json({ error: "This section is disabled for your account.", code: "CAPABILITY_DISABLED" }); return;
  }
  next();
});
for (const [prefix, capability] of [["/dashboard", "viewDashboard"], ["/insights", "viewInsights"], ["/emails", "viewEmailCenter"], ["/nexora-ai", "viewNexoraAi"]]) {
  app.use(prefix, (req, res, next) => {
    if (!accountCan(req.account, capability)) { res.status(403).json({ error: "This section is disabled for your account.", code: "CAPABILITY_DISABLED" }); return; }
    next();
  });
}

function hasAzureConfig() {
  return Boolean(process.env.AZURE_CLIENT_ID && process.env.AZURE_TENANT_ID && process.env.AZURE_CLIENT_SECRET && process.env.AZURE_REDIRECT_URI);
}

const ODOO_TEST_SERVER_HOST = scheduledOdooTargetPolicy.hosts.find((host) => host !== "127.0.0.1");
const ODOO_TEST_DATABASES = new Set(scheduledOdooTargetPolicy.databases);

const odooDefaults = {
  baseUrl: `http://${ODOO_TEST_SERVER_HOST}:8069`,
  db: "kozmandb"
};

function odooPassword() {
  return process.env.ODOO_PASSWORD || process.env.ODOO_API_KEY || "";
}

function hasOdooConfig() {
  return Boolean(odooBaseUrl() && odooDatabase() && process.env.ODOO_USERNAME && odooPassword());
}

function odooBaseUrl() {
  return String(process.env.ODOO_URL || odooDefaults.baseUrl).replace(/\/+$/, "");
}

function odooDatabase() {
  return process.env.ODOO_DB || odooDefaults.db;
}

// UID 1740: the write gate's verdict must be observable at boot, not only when it refuses.
//
// scheduledJobTarget() logs nothing when the decision is ALLOWED, and it is only ever evaluated when a
// scheduled job fires. At boot, silence therefore means "permitted" and "no job has run yet" equally.
// Refusals were never silent: this gate's skip line arrived in the same commit as the gate (38adb2d).
// What refusals were not is ENFORCED — a line nobody reads changes nothing. So this line exists as the
// INPUT to docs/deploy-boot-guard.sh, which fails a deploy unless it says PERMITTED for kozmandb. The
// check is the fix; the line is what it reads.
//
// It reports the database the GATE sees -- gatedOdooDatabase(), the raw ODOO_DB value -- and deliberately
// NOT odooDatabase(), which falls back to odooDefaults.db = "kozmandb", the ONLY allowlisted database. With
// ODOO_DB unset the gate refuses every write while a fallback-built line would print PERMITTED and
// "scheduled writes will run". See gatedOdooDatabase() in scheduled-odoo-target.mjs.
//
// The line and scheduledJobTarget() both CALL one inputs function, so the line renders the same decision
// the shared gate computes: two separately written input lists can agree today and drift at the next
// edit. It does NOT cover a job that adds its own check after that decision, or misreads it — the line
// cannot see per-job divergence, and the harness only drives the jobs a refusal does not stop (see the
// branch record, §8).
function scheduledOdooTargetInputs() {
  return { configured: hasOdooConfig(), baseUrl: odooBaseUrl(), database: gatedOdooDatabase() };
}

function logScheduledOdooTargetVerdict() {
  console.log(scheduledOdooTargetVerdictLine(scheduledOdooTargetInputs()).line);
}

function scheduledJobTarget(jobName) {
  const decision = scheduledOdooTargetDecision(scheduledOdooTargetInputs());
  if (!decision.allowed) console.warn(`[scheduler] ${jobName} skipped: ${decision.reason} (${decision.code}).`);
  return decision;
}

// Ticket 1800 (D2): one automatic run at a time. The job checks a month's batch and then creates its missing
// tasks one by one, with awaits in between, so a second run that starts meanwhile (the lazy dashboard trigger,
// the 09:00 tick, POST /notifications/scan-overdue, the startup trigger) reads the batch the first is still
// creating and creates the same tasks again. A trigger that arrives during a run is skipped and logged; the
// run in progress covers the same rows. Set before the first await, cleared in `finally`. The manual
// materialize route does not come through here and is not covered.
let automaticMonthlyRunInFlight = false;
async function runAutomaticMonthlyEngagements(trigger) {
  if (!automaticMonthlyEngagements.enabled) {
    console.warn(`[monthly-engagements] ${trigger} skipped: ${automaticMonthlyEngagements.code} — ${automaticMonthlyEngagements.reason}.`);
    return { skipped: true, code: automaticMonthlyEngagements.code };
  }
  if (automaticMonthlyRunInFlight) {
    console.warn(`[monthly-engagements] ${trigger} skipped: AUTO_MONTHLY_RUN_IN_PROGRESS — a run is already in progress.`);
    return { skipped: true, code: "AUTO_MONTHLY_RUN_IN_PROGRESS" };
  }
  automaticMonthlyRunInFlight = true;
  try {
    return await runMonthlyEngagements();
  } finally {
    automaticMonthlyRunInFlight = false;
  }
}

function isReadOnlyOdooSession() {
  return /codex\.api@kozman\.local/i.test(process.env.ODOO_USERNAME || "");
}

// ── UID 1606b — AN ENVIRONMENT REFUSAL IS NOT AN AUTHORITY REFUSAL ───────────────────────────────
//
// Both kill-switches below answered a BARE 403 — the same status, and the same shape of body, that an
// authorization denial answers. A 403 that two different mechanisms produce cannot verify either one,
// and that is not hypothetical: R-30's own wire control asserted that `PATCH /tasks/:id/assign` refuses
// a zero-capability caller, went green, and proved nothing about the capability model — because
// rejectNonTestServerWrite fired FIRST and the row could not tell the two apart.
//
// The distinguishing mark is a `code`, emitted through ONE helper so the next kill-switch inherits it
// instead of someone remembering to add it. The structural property this makes checkable: a guard that
// can refuse and does NOT read the caller is an environment guard, and every one of them must come
// through here — a predicate over the AST rather than a list of names to maintain.
//
// STATUS STAYS 403, deliberately. No client code reads `code` today (measured: no `.code` handling
// anywhere in src/), so adding the field is additive and cannot change a UI path. 503 is the
// semantically better answer for "this deployment cannot write" and is recorded as a follow-up rather
// than folded into a round whose job is gating.
const ENVIRONMENT_REFUSAL_FALLBACK = "ENVIRONMENT_REFUSAL";
const ENVIRONMENT_REFUSAL_CODES = ["ODOO_READ_ONLY", "ODOO_NOT_TEST_SERVER", "ODOO_NOT_TEST_DATABASE", ENVIRONMENT_REFUSAL_FALLBACK];
// An unrecognised code DOWNGRADES to the family marker rather than being dropped. Dropping it would
// return the refusal to being indistinguishable from an authority denial — refusing to act would
// reinstate the very defect this helper exists to remove. So it enforces, and complains loudly.
function environmentRefusal(res, code, error) {
  const safe = ENVIRONMENT_REFUSAL_CODES.includes(code) ? code : ENVIRONMENT_REFUSAL_FALLBACK;
  if (safe !== code) {
    console.error(`[env-refusal] UID 1606b: unrecognised code ${JSON.stringify(code)} — emitting `
      + `${ENVIRONMENT_REFUSAL_FALLBACK} so this refusal stays distinguishable from an authority denial. `
      + `Add the code to ENVIRONMENT_REFUSAL_CODES.`);
  }
  // Stamped on the response so the UID 1450 report can tell an environment refusal from an authority
  // one on the way out. Read there, never sent: it is a property of the object, not a header.
  res.__r30RefusalCode = safe;
  res.status(403).json({ error, code: safe });
  return true;
}

function rejectReadOnlyOdooWrite(res) {
  if (!isReadOnlyOdooSession()) return false;
  return environmentRefusal(res, "ODOO_READ_ONLY",
    "This Odoo connection is read-only. Sign in with a writable user session to create or update records.");
}

function rejectNonTestServerWrite(res) {
  const database = gatedOdooDatabase();   // UID 1740: the one derivation every write gate shares
  if (database && ODOO_TEST_DATABASES.has(database)) return false;
  const reason = database
    ? `database ${JSON.stringify(database)} is not in the test write allowlist`
    : "ODOO_DB is not configured";
  console.error(`[env-refusal] write blocked: ${reason}`);
  return environmentRefusal(res, "ODOO_NOT_TEST_DATABASE",
    `Write operations are only permitted on the test server's allowlisted database. ${reason}.`);
}

async function callOdoo(service, method, args = []) {
  if (!hasOdooConfig()) {
    throw new Error("Odoo is not configured.");
  }

  const response = await axios.post(`${odooBaseUrl()}/jsonrpc`, {
    jsonrpc: "2.0",
    method: "call",
    params: { service, method, args },
    id: Date.now()
  }, {
    timeout: 45000 // Q7/Q11: raised from 15s (shared Odoo timeout chokepoint)
  });

  if (response.data?.error) {
    throw new Error(response.data.error.data?.message || response.data.error.message || "Odoo request failed.");
  }

  return response.data?.result;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withOdooRateLimitRetry(request) {
  try {
    return await request();
  } catch (error) {
    if (error.response?.status !== 429) throw error;
    await wait(900);
    return request();
  }
}

function sessionCookieFromHeaders(headers = {}) {
  const cookies = headers["set-cookie"] || headers["Set-Cookie"] || [];
  return cookies.map((cookie) => String(cookie).split(";")[0]).join("; ");
}

// True when an Odoo error indicates the cached web session is no longer valid.
function isOdooSessionExpired(error) {
  const name = error?.odooError?.data?.name || "";
  const msg = error?.message || error?.odooError?.data?.message || error?.odooError?.message || "";
  return /SessionExpired/i.test(name) || /session expired|invalid session|session_id|expired session/i.test(msg);
}

async function getOdooSession(forceReauth = false) {
  if (!forceReauth && odooSessionCache?.cookie && odooSessionCache?.uid) return odooSessionCache;

  if (!hasOdooConfig()) {
    throw new Error("Odoo is not configured.");
  }

  const response = await axios.post(`${odooBaseUrl()}/web/session/authenticate`, {
    jsonrpc: "2.0",
    method: "call",
    params: {
      db: odooDatabase(),
      login: process.env.ODOO_USERNAME,
      password: odooPassword()
    },
    id: Date.now()
  }, {
    timeout: 15000
  });

  if (response.data?.error) {
    throw new Error(response.data.error.data?.message || response.data.error.message || "Odoo authentication failed.");
  }

  const uid = response.data?.result?.uid;
  if (!uid) throw new Error("Odoo authentication failed.");
  odooSessionCache = {
    uid,
    username: response.data?.result?.username || process.env.ODOO_USERNAME,
    cookie: sessionCookieFromHeaders(response.headers)
  };
  return odooSessionCache;
}

let odooAuth = null; // cached { uid, username } from common.authenticate

// Authenticate over Odoo's RPC endpoint (execute_kw). API keys work here, NOT on the interactive
// /web/session/authenticate login — so we resolve a uid once and call execute_kw with it.
// odooPassword() returns ODOO_PASSWORD, falling back to ODOO_API_KEY; authenticate accepts either.
async function getOdooUid(force = false) {
  if (!force && odooAuth?.uid) return odooAuth;
  if (!hasOdooConfig()) throw new Error("Odoo is not configured.");
  const uid = await callOdoo("common", "authenticate", [odooDatabase(), process.env.ODOO_USERNAME, odooPassword(), {}]);
  if (!uid) throw new Error("Odoo authentication failed — check ODOO_USERNAME and ODOO_PASSWORD / ODOO_API_KEY.");
  odooAuth = { uid, username: process.env.ODOO_USERNAME };
  return odooAuth;
}

function isOdooAuthError(error) {
  return /access denied|session expired|invalid.*(session|credential|api key)|expired session/i.test(String(error?.message || ""));
}

// THE RECORD CHOKE POINT — keyed on the FIELD, not on the verb.
//
// AUD-R4-B-1. The previous pass put the chatter neutraliser inside postKwargs() and wrote, in a comment,
// that "a route CANNOT be written that forgets". It could, and two already had: PATCH and DELETE on the
// activities routes write a permanent chatter body through `mail.message.write`, which never goes near
// postKwargs. The mistake was keying the guard on the VERB (`message_post`) after enumerating its call
// sites by grep, when the class is the FIELD — anything that lands in `mail.message.body`.
//
// So the guard moves here, to the single function every Odoo call in this file already passes through,
// and it asks what FIELD is being written rather than which route is writing it. A new route inherits it
// with no action by its author, which is the only version of "cannot forget" that is true. Enumerations
// maintained by hand are what produced this finding, the one before it, and the one before that.
// The FIELDS that carry human-authored free text into a permanent Odoo record, by model. Keyed on the
// field rather than on the route, so a new writer inherits the guard with no action by its author.
//
// AUD-R5-B-1 widened this from one key to three. AUD-R6-F-9 says why widening was the wrong move:
//
//     A HAND-MAINTAINED ALLOWLIST OF LENGTH n IS THE SAME DEFECT AT n AS AT 1. It is the DIRECTION OF
//     THE DEFAULT that is wrong, not the length of the list.
//
// The three-key map was shipped in the same commit whose comment reads "a guard keyed on one field name
// is an enumeration of length one" — and its default for an unlisted model or field was still PASS
// THROUGH. Measured at 247778b: `res.partner.create {name}` stored a U+202E raw, `project.project.create
// {name}` raw, `project.task.write {name}` raw, and `ir.attachment.create {name}` stored a caller's
// filename byte-identical including U+202E and a raw tab — the canonical extension spoof, in a permanent
// record and in a download header. Meanwhile `project.task.description`, which IS in the map, has no
// request-body writer at all. The map covered a field nobody writes from user input and missed every
// field that is.
//
// So the classification asks what a value IS, not where it lives. Every STRING in the vals of a create
// or a write is text on its way into a permanent record, and is neutralised. Two tiers, because
// "neutralise" means different things for a paragraph and for an identifier:
//
//   TIER 2 — the long-form PROSE fields below get neutraliseForChatter: newlines preserved, runs
//            collapsed, bounded at CHATTER_BODY_MAX. Naming them is a statement about SHAPE, and a
//            field missing from this list is still neutralised, just as tier 1.
//   TIER 1 — EVERYTHING ELSE gets denyRecordControls plus a code-point bound, and nothing else. It
//            removes the classes that make a record render as something other than what it says, and it
//            does not touch spacing, case or content — so `1_done`, a date, an xmlid and an email pass
//            through byte-identical while a U+202E in a filename does not.
const RECORD_PROSE_FIELDS = {
  "mail.message": ["body"],
  "crm.lead": ["description"],
  "project.task": ["description"],
};
// RECORD_FIELD_MAX is declared far above, beside denyRecordControls — see the note there.
// Values that are an OPAQUE PAYLOAD rather than authored text — a base64 file, an image, a credential.
// Exempt from the LENGTH bound only; the control denial still runs over them and is provably the
// identity on base64, whose alphabet contains no Cc/Cf/Zl/Zp. This is an exemption FROM a safe default,
// which is the direction that fails correctly: a payload field missing from here is truncated, which is
// a loud, reproducible defect, where a field missing from the old allowlist was silently unguarded.
const OPAQUE_RECORD_FIELDS = new Set([
  "ir.attachment.datas", "ir.attachment.raw", "ir.attachment.db_datas",
  "res.users.password", "res.users.image_1920", "res.partner.image_1920", "res.partner.image_128",
]);
function neutraliseRecordValue(model, field, value) {
  if (typeof value !== "string") return value;
  if ((RECORD_PROSE_FIELDS[model] || []).includes(field)) return neutraliseForChatter(value);
  const denied = denyRecordControls(value);
  return OPAQUE_RECORD_FIELDS.has(`${model}.${field}`) ? denied : boundCodePoints(denied, RECORD_FIELD_MAX);
}
function neutraliseRecordFields(model, method, args, kwargs) {
  let a = args, k = kwargs;
  const fixVals = (vals) => {
    if (!vals || typeof vals !== "object" || Array.isArray(vals)) return vals;
    let next = null;
    for (const [f, v] of Object.entries(vals)) {
      if (typeof v !== "string") continue;
      const clean = neutraliseRecordValue(model, f, v);
      if (clean === v) continue;
      if (!next) next = { ...vals };
      next[f] = clean;
    }
    return next || vals;
  };
  if (method === "message_post" && k && typeof k === "object" && "body" in k) {
    k = { ...k, body: neutraliseForChatter(k.body) };
  } else if (method === "write" || method === "create") {
    // write: [ids, vals] — create: [vals] or [[vals, ...]]
    const i = method === "write" ? 1 : 0;
    if (Array.isArray(a) && a.length > i) {
      const target = a[i];
      const next = Array.isArray(target) ? target.map(fixVals) : fixVals(target);
      if (next !== target) { a = a.slice(); a[i] = next; }
    }
  }
  return { args: a, kwargs: k };
}

async function executeOdoo(model, method, args = [], kwargs = {}, _retried = false) {
  ({ args, kwargs } = neutraliseRecordFields(model, method, args, kwargs));
  // New CRM round 4b (plan §2.4): THE ONE CRM WRITE GATE. It acts only while a CRM scope is open (a handover
  // attempt, or /materialize and the monthly job on a CRM delivery row); with no scope open this is a no-op and
  // every caller behaves exactly as before. The decision sees the neutralised values that would be sent.
  const crmScope = crmOdooScope.getStore();
  if (crmScope) {
    const d = crmOdooScopeDecision(crmScope, { model, method, args, switchOn: CRM_HANDOVER_ODOO_WRITES });
    if (!d.ok) {
      console.error(`[crm] refused an Odoo ${String(model)}.${String(method)} handover call (${d.code})`);
      throw deliveryError("CRM_ODOO_HANDOVER_REFUSED", d.reason);
    }
  }
  const { uid } = await getOdooUid();
  try {
    const result = await withOdooRateLimitRetry(() =>
      callOdoo("object", "execute_kw", [odooDatabase(), uid, odooPassword(), model, method, args, kwargs])
    );
    if (crmScope) crmOdooScopeRecord(crmScope, { model, method, result });
    return result;
  } catch (error) {
    // Re-authenticate once on an auth error so the server self-heals instead of failing every call.
    if (!_retried && isOdooAuthError(error)) {
      odooAuth = null;
      await getOdooUid(true);
      return executeOdoo(model, method, args, kwargs, true);
    }
    throw error;
  }
}

// New CRM round 4b (plan §2.4 b). The write gate's conditions as a PREDICATE: a background handover attempt has no
// response left to write a refusal to, so it cannot use the res-writing rejectors above (which stay as they are).
// The database comes from the same derivation those rejectors use; the environment is never read here directly.
function odooWriteEnvironmentProblem() {
  const database = gatedOdooDatabase();
  if (!database || !ODOO_TEST_DATABASES.has(database)) return "ODOO_NOT_TEST_DATABASE";
  if (isReadOnlyOdooSession()) return "ODOO_READ_ONLY";
  if (!engagementRecoveryIntegrity.available) return engagementRecoveryIntegrity.code;
  return null;
}
// The only way to open a CRM write scope. Refused while the switch is off or the environment cannot write, so no
// CRM write can start from a scope opened under the wrong conditions. Nothing may start background work inside a
// scope: the scope travels with every promise created within it.
function runInCrmOdooScope(scope, fn) {
  if (!CRM_HANDOVER_ODOO_WRITES) throw deliveryError("CRM_ODOO_WRITES_OFF", "Odoo writes from the CRM handover are switched off.");
  const problem = odooWriteEnvironmentProblem();
  if (problem) {
    const error = deliveryError("WRITE_GATE", `Odoo writes are not possible here (${problem}).`);
    error.problem = problem;
    throw error;
  }
  return crmOdooScope.run(scope, fn);
}

function cachedOdooValue(key, ttlMs = 5 * 60 * 1000) {
  const entry = odooCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > ttlMs) {
    odooCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedOdooValue(key, value) {
  odooCache.set(key, { value, createdAt: Date.now() });
  return value;
}

async function getOdooFields(model) {
  const cacheKey = `fields:${model}`;
  const cached = cachedOdooValue(cacheKey);
  if (cached) return cached;
  const fields = await executeOdoo(model, "fields_get", [], { attributes: ["string", "type"] });
  return setCachedOdooValue(cacheKey, fields || {});
}

async function searchReadOdoo(model, domain = [], fields = [], options = {}) {
  const availableFields = await getOdooFields(model);
  const safeFields = fields.filter((field) => availableFields[field]);
  return executeOdoo(model, "search_read", [domain], {
    ...options,
    fields: safeFields.length ? safeFields : ["id"],
    limit: options.limit ?? 200
  });
}

function odooName(value) {
  return Array.isArray(value) ? value[1] : value || "";
}

function normalizeOdooPartner(partner) {
  return {
    id: partner.id,
    name: partner.name || "Unnamed contact",
    email: partner.email || "",
    phone: partner.phone || "",
    company: odooName(partner.parent_id),
    companyId: Array.isArray(partner.company_id) ? partner.company_id[0] : null,
    customerRank: partner.customer_rank || 0,
    supplierRank: partner.supplier_rank || 0
  };
}

// ── Client Contacts (mirrors Odoo's Contacts / res.partner) ──
// Firm-internal email domains — partners on these are Kozman staff, not clients.
const INTERNAL_EMAIL_DOMAINS = (process.env.INTERNAL_EMAIL_DOMAINS || "kozman.co,faroukkozman.net,benchmark-consultancy.com")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
function isInternalEmail(email) {
  const d = String(email || "").split("@")[1]?.toLowerCase();
  return Boolean(d) && INTERNAL_EMAIL_DOMAINS.includes(d);
}
function normalizeClientContact(p, tagMap = {}) {
  const address = [p.street, p.street2, p.city, odooName(p.state_id), p.zip, odooName(p.country_id)].filter(Boolean).join(", ");
  const tagIds = Array.isArray(p.category_id) ? p.category_id : [];
  return {
    id: `partner-${p.id}`,
    partnerId: p.id,
    source: "contact",
    name: p.name || p.display_name || "Unnamed contact",
    isCompany: Boolean(p.is_company),
    type: p.is_company ? "Company" : "Individual",
    company: p.is_company ? "" : odooName(p.parent_id),
    parentId: Array.isArray(p.parent_id) ? p.parent_id[0] : null,
    jobPosition: p.function || "",
    email: p.email || "",
    phone: p.phone || "",
    mobile: p.mobile || "",
    address,
    city: p.city || "",
    country: odooName(p.country_id),
    website: p.website || "",
    vat: p.vat || "",
    title: odooName(p.title),
    tags: tagIds.map((id) => tagMap[id]).filter(Boolean),
    isCustomer: (p.customer_rank || 0) > 0,
    isSupplier: (p.supplier_rank || 0) > 0,
    salesperson: odooName(p.user_id),
    companyOwner: odooName(p.company_id),
    companyOwnerId: Array.isArray(p.company_id) ? p.company_id[0] : null,
    childCount: Array.isArray(p.child_ids) ? p.child_ids.length : 0,
    // `res.partner.comment` is an Odoo html field. This surface never writes it back, but two creates set it:
    // the old CRM's ensureLeadPartner (a fixed "Created from CRM lead via dashboard"; retired in round 7, the
    // partners it made remain) and the new CRM handover (its ASCII client marker). It has no entry in
    // RECORD_PROSE_FIELDS, so those values pass tier 1 unchanged and the HTML-grade remover here is the inverse
    // of what Odoo applies to the field.
    note: htmlToPlainText(p.comment).replace(/\n+/g, " ").trim(),
    createdAt: p.create_date || "",
    updatedAt: p.write_date || ""
  };
}
function normalizeLeadContact(l) {
  return {
    id: `lead-${l.id}`,
    leadId: l.id,
    source: "lead",
    name: l.contact_name || l.partner_name || l.name || "Lead contact",
    isCompany: false,
    type: "Lead",
    company: l.partner_name || "",
    parentId: null,
    jobPosition: l.function || "",
    email: l.email_from || "",
    phone: l.phone || "",
    mobile: "",
    address: [l.city, odooName(l.country_id)].filter(Boolean).join(", "),
    city: l.city || "",
    country: odooName(l.country_id),
    website: "",
    vat: "",
    title: "",
    tags: [],
    isCustomer: false,
    isSupplier: false,
    salesperson: odooName(l.user_id),
    companyOwner: odooName(l.company_id),
    companyOwnerId: Array.isArray(l.company_id) ? l.company_id[0] : null,
    childCount: 0,
    note: "",
    opportunity: l.name || "",
    stage: odooName(l.stage_id),
    createdAt: "",
    updatedAt: ""
  };
}
// Merge real Odoo contacts (res.partner) with lead contacts that have no linked
// partner yet, so every piece of contact info that was entered shows up here.
async function fetchClientContacts() {
  let tagMap = {};
  try {
    const cats = await searchReadOdoo("res.partner.category", [], ["id", "name"], { limit: 500 });
    tagMap = Object.fromEntries(cats.map((c) => [c.id, c.name]));
  } catch (_) { /* tags optional */ }

  // Exclude internal staff so this is a CLIENT directory: internal (non-portal) users and
  // the firm's own company records. Employees all have internal logins, so this removes them
  // too — external contacts and portal (client) users remain.
  const excludeIds = new Set();
  try {
    const internalUsers = await searchReadOdoo("res.users", [["share", "=", false]], ["partner_id"], { limit: 1000 });
    for (const u of internalUsers) if (Array.isArray(u.partner_id)) excludeIds.add(u.partner_id[0]);
    const ownCompanies = await searchReadOdoo("res.company", [], ["partner_id"], { limit: 100 });
    for (const c of ownCompanies) if (Array.isArray(c.partner_id)) excludeIds.add(c.partner_id[0]);
  } catch (_) { /* if this fails, fall back to showing all contacts */ }

  const domain = [["active", "=", true], ["type", "=", "contact"]];
  if (excludeIds.size) domain.push(["id", "not in", [...excludeIds]]);
  const partners = await searchReadOdoo(
    "res.partner",
    domain,
    ["id", "name", "display_name", "is_company", "company_type", "parent_id", "function", "email", "phone", "mobile",
      "street", "street2", "city", "state_id", "zip", "country_id", "website", "vat", "title", "category_id",
      "customer_rank", "supplier_rank", "user_id", "company_id", "child_ids", "comment", "create_date", "write_date"],
    { limit: 1000, order: "write_date desc" }
  );
  const contacts = partners.filter((p) => !isInternalEmail(p.email)).map((p) => normalizeClientContact(p, tagMap));
  const seenEmails = new Set(contacts.map((c) => c.email.toLowerCase()).filter(Boolean));

  let leadContacts = [];
  try {
    const leads = await searchReadOdoo(
      "crm.lead",
      [["type", "=", "opportunity"], ["partner_id", "=", false]],
      ["id", "contact_name", "partner_name", "email_from", "phone", "name", "user_id", "company_id", "stage_id", "function", "city", "country_id"],
      { limit: 1000, order: "write_date desc" }
    );
    leadContacts = leads
      .filter((l) => l.contact_name || l.email_from || l.partner_name)
      .filter((l) => !isInternalEmail(l.email_from))
      .filter((l) => { const e = String(l.email_from || "").toLowerCase(); return !e || !seenEmails.has(e); })
      .map(normalizeLeadContact);
  } catch (_) { /* leads optional */ }

  return [...contacts, ...leadContacts];
}
// Find-or-create a client company partner by name — used when a project/engagement
// gives a client name but no linked partner id, so new projects reference their client.
// Find-or-create the client's res.partner. Callers pass a name ONLY when the lead/engagement has no
// partner id (both call sites prefer an explicit id), so this is the fallback resolution path.
//
// Matching is EXACT but case- and whitespace-insensitive. Odoo's `=` is case-SENSITIVE, so a lead
// naming its client "zoom" while the partner is "Zoom" minted a duplicate on every onboarding.
// `=ilike` is Odoo's case-insensitive EXACT match (NOT substring) — the right operator here. Two
// guards sit on top of it:
//   * `%` and `_` are wildcards inside an =ilike pattern, so they are escaped — an unescaped "A_B"
//     would otherwise match "AxB".
//   * every returned row is re-checked in JS with a normalized equality, so nothing that merely
//     pattern-matches can resolve. This is the actual guarantee; the escaping is defence in depth.
// Substring matching is deliberately NOT used: that is the cross-tenant hazard class ("Med" matching
// "HelioMed Clinics"). NOTE the limit of that choice — this unifies case/whitespace variants only.
// A lead whose free-text name differs from the partner's legal name ("benchmark" vs "Benchmark
// Consultancy") still resolves to a separate partner, by design.
// Ambiguity (several partners differing only in case/spacing) resolves to the LOWEST id, so repeated
// runs are deterministic instead of minting yet another duplicate.
async function ensureClientPartner(clientName, companyId) {
  const name = String(clientName || "").trim();
  if (!name) return null;
  // The write path stores denyRecordControls(name): every executeOdoo write runs neutraliseRecordFields
  // (:1924), and res.partner.name is neither prose nor opaque, so the stored bytes are
  // denyRecordControls(name). The lookup must search on that SAME value — searching the raw name means a
  // name that normalises onto an existing row (e.g. a pasted tab, U+0009 ∈ Cc) fails to match it and the
  // create branch mints a duplicate. One authority for the key and the value; norm() below still folds
  // case exactly as before, so a case-only variant keeps resolving to one row.
  const key = denyRecordControls(name);
  const norm = (value) => String(value || "").trim().toLowerCase();
  try {
    const pattern = key.replace(/([\\%_])/g, "\\$1");
    const rows = await executeOdoo("res.partner", "search_read", [[["name", "=ilike", pattern]]], { fields: ["id", "name"], limit: 50 });
    const exact = (Array.isArray(rows) ? rows : []).filter((row) => norm(row.name) === norm(key));
    if (exact.length) {
      const winner = exact.reduce((lowest, row) => (row.id < lowest.id ? row : lowest));
      if (exact.length > 1) console.warn(`ensureClientPartner: ${exact.length} partners match "${name}" (ids ${exact.map((r) => r.id).join(", ")}); resolving to ${winner.id}.`);
      return winner.id;
    }
    const vals = { name, is_company: true, customer_rank: 1 };
    if (Number(companyId)) vals.company_id = Number(companyId);
    return await executeOdoo("res.partner", "create", [vals]);
  } catch (e) {
    console.error("ensureClientPartner failed (non-fatal):", e.message);
    return null;
  }
}

function normalizeOdooInvoice(invoice) {
  return {
    id: invoice.id,
    name: invoice.name || invoice.ref || `Invoice ${invoice.id}`,
    partner: odooName(invoice.partner_id),
    partnerId: Array.isArray(invoice.partner_id) ? invoice.partner_id[0] : null, // #142: keep the id, not just the name
    date: invoice.invoice_date || "",
    dueDate: invoice.invoice_date_due || "",
    amountTotal: invoice.amount_total || 0,
    amountResidual: invoice.amount_residual || 0,
    currency: odooName(invoice.currency_id),
    paymentState: invoice.payment_state || "",
    state: invoice.state || "",
    companyId: Array.isArray(invoice.company_id) ? invoice.company_id[0] : null
  };
}

function normalizeOdooProject(project) {
  return {
    id: project.id,
    name: project.name || `Project ${project.id}`,
    partner: odooName(project.partner_id),
    partnerId: Array.isArray(project.partner_id) ? project.partner_id[0] : null, // #142: the client company id, mirroring userId/companyId — the browser needs it to scope by id, not name
    userId: Array.isArray(project.user_id) ? project.user_id[0] : null,
    user: odooName(project.user_id),
    dateStart: project.date_start || "",
    dateEnd: project.date || "",
    taskCount: project.task_count || 0,
    stage: odooName(project.stage_id),
    description: project.description || "",
    color: project.color || 0,
    active: project.active,
    allowMilestones: Boolean(project.allow_milestones),
    companyId: Array.isArray(project.company_id) ? project.company_id[0] : null
  };
}

// Monthly engagement closings are modeled as project.milestone records (one per month of the term).
function normalizeOdooMilestone(ms) {
  return {
    id: ms.id,
    name: ms.name || "",
    projectId: Array.isArray(ms.project_id) ? ms.project_id[0] : null,
    project: odooName(ms.project_id),
    deadline: ms.deadline || "",
    isReached: Boolean(ms.is_reached),
    reachedDate: ms.reached_date || "",
    taskIds: Array.isArray(ms.task_ids) ? ms.task_ids : [],
    sequence: ms.sequence || 0
  };
}

function normalizeOdooTask(task) {
  return {
    id: task.id,
    name: task.name || `Task ${task.id}`,
    project: odooName(task.project_id),
    partner: odooName(task.partner_id),
    partnerId: Array.isArray(task.partner_id) ? task.partner_id[0] : null, // #142: keep the id, mirroring stageId/projectId
    assignees: Array.isArray(task.user_ids) ? task.user_ids : [],
    deadline: task.date_deadline ? String(task.date_deadline).slice(0, 10) : "", // Q4: strip Odoo's " 00:00:00" so formatDate (task detail panel) renders a date, not "n/a"
    stage: odooName(task.stage_id),
    stageId: Array.isArray(task.stage_id) ? task.stage_id[0] : null,
    state: task.state || "",
    projectId: Array.isArray(task.project_id) ? task.project_id[0] : null,
    priority: task.priority || "0",
    description: task.description || "",
    parentId: Array.isArray(task.parent_id) ? task.parent_id[0] : null,
    childIds: Array.isArray(task.child_ids) ? task.child_ids : [],
    tagIds: Array.isArray(task.tag_ids) ? task.tag_ids : [],
    isRecurring: Boolean(task.recurring_task || task.x_recurring_task || /recurring/i.test(task.description || "")),
    recurrenceId: Array.isArray(task.recurrence_id) ? task.recurrence_id[0] : null,
    frequency: task.x_recurrence_frequency || (/(quarterly)/i.test(task.description || "") ? "Quarterly" : /(annual)/i.test(task.description || "") ? "Annual" : "Monthly"),
    lastCompletedDate: task.date_last_stage_update || "",
    createdDate: task.create_date || "",
    allocatedHours: Number(task.allocated_hours) || 0,
    color: task.color || 0,
    companyId: Array.isArray(task.company_id) ? task.company_id[0] : null,
    milestoneId: Array.isArray(task.milestone_id) ? task.milestone_id[0] : null,
    milestone: odooName(task.milestone_id)
  };
}

function odooTaskPriority(priority) {
  const s = String(priority); // Odoo native: 0=Low 1=Normal 2=High 3=Critical
  return s === "3" || s === "2" ? "high" : s === "0" ? "low" : "medium";
}

// THE READ SIDE OF THE ROUND TRIP (AUD-R5-B-1, corrected by AUD-R6-F-1).
//
// The previous pass NARROWED the stripper — `<` or `</` + an ASCII letter instead of `<` + anything —
// and declared the class closed. It was not closed. Measured at 247778b on the recorded `crm.lead`
// write args: an author who types
//     Client disputes the accrual: net <gross, and tax >VAT for Q1. Escalate before filing.
// still loses 17 of 85 code points on an ordinary open-and-save, and the record reads as a complete,
// shorter sentence. Narrowing what a function calls a tag cannot make it safe over input that is not
// markup, because the narrowed form still has author strings inside it. The transform had to GO, and
// this commit removes it rather than shrinking it a third time.
//
// THE RULE THAT REPLACES IT, and the reason it is a rule and not a list of call sites:
//
//     A FIELD'S ENCODING IS A FACT ABOUT ITS PRODUCER, NOT ABOUT ITS SHAPE.
//
// The rule holds. Applying it needs the producer of each field identified correctly, and the identity
// of the producer is a question about the WRITE CALL, not about which map the field is listed in:
//
//   · `crm.lead.description` — this application writes it with a direct `write`. Odoo does not escape
//     an RPC write, so raw author text is at rest, including a literal `<`. NO transform on read; any
//     would be pure subtraction from the author's sentence. That is AUD-R6-F-1 and it stands.
//   · `mail.message.body` — written by Odoo's `message_post`, which WRAPS in <p> and ESCAPES the
//     author's text. Measured, not inferred (2026-07-29, demo Odoo). The read therefore inverts it:
//     see chatterBodyText.
//
// CORRECTION (UID 1335). An earlier revision of this comment read "there is no third case and no shape
// test anywhere, so a future author cannot reintroduce this defect by adding a route". The data
// falsifies it: `mail.message.body` was in the write map AND arrives markup-wrapped, because the
// application does not write it directly — message_post does. That sentence is recorded in
// docs/branches/t1-staff-onboarding-and-display.md as the ninth impossibility claim found false on this
// project. What follows describes what the code does, and stops there.
//
// A field is added to this reasoning by naming its write call and reading back what Odoo stored for it.
//
// PRODUCT CONSEQUENCE. A record authored in Odoo's OWN UI still holds markup this application did not
// write. On the chatter path that markup is now removed on read and its entities decoded, so the reader
// sees the text. On the notes path it is shown literally, because removing it there would delete author
// text. React renders both into text nodes (no dangerouslySetInnerHTML / v-html anywhere in src/, and
// the server emits no text/html response), so literal markup is a display artefact, never execution.
//
// Entities are decoded on the chatter path ONLY, where message_post is what introduced them. On the
// notes path they are still left alone: that path stores plain text, so decoding would corrupt a
// literal `&amp;` an author typed.

// The HTML-grade remover, for values whose producer DECLARES them HTML. It removes everything an HTML
// parser treats as markup rather than only element tags — doctypes, processing instructions, comments,
// downlevel-revealed conditionals (`<![if !supportLists]>` / `<![endif]>`), CDATA, and the CONTENT of
// <script>/<style>, which is not text either. The tag-shaped pattern this replaces let all of those
// through on the Outlook path, which genuinely does receive HTML (AUD-R6-F-13): a preview line began
// with the XHTML doctype and carried MSO conditionals inline.
//
// N.B. the ordering of the alternation is load-bearing: comments and CDATA are consumed before the
// generic `<!...>` arm, which would otherwise stop at the first `>` inside them.
const HTML_SCRIPT_OR_STYLE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const HTML_MARKUP = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!\[[\s\S]*?\]>|<[!?][^>]*>|<\/?[a-zA-Z][^>]*>/g;
// `replacement` is a PARAMETER rather than a second inlined copy of the regex (AUD-R6-N-2). The two
// call-site policies that used to diverge — "" on the notes path and " " on the chatter path — produced
// `feeoriginal` on one surface and `fee original` on the other for one input, from what a comment
// called a single stripper. Where two sites need different replacement semantics, that is an argument.
// Odoo returns `false`, not "", for an empty char/text/html field. A value read back for display or for
// re-saving must become "" when absent and itself when present — never the string "false", which
// String(x) produces and which a save path would then write into the record as content.
function storedText(value) {
  return typeof value === "string" ? value : "";
}
function htmlToPlainText(html, { replacement = " " } = {}) {
  return String(html ?? "")
    .replace(HTML_SCRIPT_OR_STYLE, replacement)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n")
    .replace(HTML_MARKUP, replacement)
    .replace(/&nbsp;/gi, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/[^\S\n]*\n/g, "\n")
    .trim();
}
// Entity decoding, which htmlToPlainText deliberately does not do on its own. Single pass, so
// `&amp;lt;` yields the literal `&lt;` an author typed rather than being decoded twice into `<`. An
// unrecognised entity is left as written rather than guessed at; numeric forms are bounded to valid
// code points.
const HTML_NAMED_ENTITIES = { lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
function decodeHtmlEntities(text) {
  return String(text ?? "").replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, ref) => {
    if (ref[0] === "#") {
      const cp = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return whole;
      try { return String.fromCodePoint(cp); } catch { return whole; }
    }
    const key = ref.toLowerCase();
    if (key === "amp") return "&";
    return Object.prototype.hasOwnProperty.call(HTML_NAMED_ENTITIES, key) ? HTML_NAMED_ENTITIES[key] : whole;
  });
}
// THE CHATTER READ — one transform, named for the producer it inverts (UID 1335).
//
// `mail.message.body` is written by Odoo's `message_post`, not by a direct `write` from this
// application, and message_post WRAPS the body in <p> and ENTITY-ESCAPES the author's text. Measured
// against the demo Odoo on 2026-07-29: posting
//     Client disputes the accrual: net <gross, and tax >VAT for Q1. Escalate before filing.
// stores
//     <p>Client disputes the accrual: net &lt;gross, and tax &gt;VAT for Q1. Escalate before filing.</p>
// so a read that returns the stored value hands the reader `<p>` and `&lt;` literally.
//
// This APPLIES the AUD-R6-F-1 rule rather than reversing it. The rule — a field's encoding is a fact
// about its producer, not about its shape — is what that pass got right. What it got wrong is WHICH
// producer writes this field: it reasoned about the value this application SENDS (where "no markup" is
// true) and not about what Odoo STORES after message_post. Applied to the actual producer, the same
// rule requires this transform.
//
// It also does not re-run that defect's data loss. AUD-R6-F-1 deleted the span between an author's `<`
// and their next `>`. Here those brackets are at rest as `&lt;`/`&gt;`, which are not tag-shaped, so
// HTML_MARKUP cannot match them, and decoding returns the exact characters typed.
// docs/chatter-body-matrix.mjs asserts that sentence round-trips byte-for-byte.
//
// `crm.lead.description` is the OTHER producer and keeps NO transform: this application writes it with
// a direct `write`, which Odoo does not escape, so raw author `<` is at rest there and stripping would
// subtract from it.
//
// SECOND RULE, which decides where this may be called at all: a transform is safe on a READ-FOR-DISPLAY
// path and destructive on a READ-FOR-EDIT path, because the latter's value is written back and the
// transform is then persisted. (The old CRM's activity reader, retired in round 7, was read-for-edit and kept
// `storedText` for exactly that reason.)
function chatterBodyText(value) {
  return decodeHtmlEntities(htmlToPlainText(storedText(value)));
}

function isOdooAccessDenied(error) {
  return /not allowed to access|access.*denied|Contact your administrator/i.test(error?.message || "");
}

async function findTaskStageId(stageName) {
  const stages = await executeOdoo("project.task.type", "search_read", [
    [["name", "=", stageName]]
  ], {
    fields: ["id", "name"],
    limit: 1
  });
  return stages[0]?.id || null;
}

// Find a task stage by name (optionally scoped to a project) or create it, linking it to the
// project and setting its order so template stages render in sequence. Falls back to a plain
// lookup if project_ids/sequence are not writable.
// New CRM round 4a (C8): `strict` (CRM delivery rows only) never falls back to the GLOBAL lookup, which can return
// another project's or another company's stage; it throws STAGE_UNAVAILABLE instead.
async function findOrCreateTaskStage(stageName, projectId, sequence = 0, phase = null, { strict = false } = {}) {
  if (strict && !asPositiveId(projectId)) throw deliveryError("STAGE_UNAVAILABLE", `Task stage "${stageName}" needs a project.`);
  try {
    // Search on the write-path value (denyRecordControls), not the raw name — a stage whose stored name
    // was control-stripped is otherwise missed on every period, minting one duplicate row per period.
    const key = denyRecordControls(stageName);
    const existing = await executeOdoo("project.task.type", "search_read", [
      projectId ? [["name", "=", key], ["project_ids", "in", [projectId]]] : [["name", "=", key]]
    ], { fields: ["id"], limit: 1 });
    // T1.4b: the phase is pinned HERE and only here — where the id is known to be project-scoped and the
    // phase came from the template KEY this call was made with, never from a matched string. Gated on
    // projectId because without it the search above is GLOBAL and can return another project's stage.
    if (existing.length) { if (projectId) pinStagePhase(existing[0].id, phase, "template", stageName, projectId); return existing[0].id; }

    const values = { name: stageName, sequence };
    if (projectId) values.project_ids = [[4, projectId]];
    const createdId = await executeOdoo("project.task.type", "create", [values]);
    if (projectId) pinStagePhase(createdId, phase, "template", stageName, projectId);
    return createdId;
  } catch (error) {
    console.error(`Task stage find/create failed for "${stageName}":`, error.message);
    if (strict) throw deliveryError("STAGE_UNAVAILABLE", `Task stage "${stageName}" could not be found or created in project ${projectId}: ${error.message}`);
    // DELIBERATELY NO PIN ON THIS PATH. findTaskStageId is a GLOBAL lookup with no project filter, so it
    // can return a DIFFERENT project's stage id; pinning that would mis-classify a stage this project
    // does not own. Unpinned means unresolved, which every consumer treats as internal (fail closed).
    try {
      return await findTaskStageId(stageName);
    } catch (_) {
      return null;
    }
  }
}

// Create a template's tasks into an EXISTING project. Shared by the one-time engagement path
// (materializeOneTimeEngagement) and the monthly-engagement engine (per-period task batches linked to a milestone).
// opts: { managerId, teamMemberIds, deadline, milestoneId, periodLabel, seedDelayed (# of back-dated tasks) }
async function createTemplateTasks(projectId, templateName, opts = {}) {
  // New CRM round 4a (C2): a CRM delivery row passes its template, resolved strictly by id; every other caller
  // resolves by name exactly as before.
  const template = opts.template || resolvedProjectTemplate(templateName);
  const managerId = Number(opts.managerId);
  const teamMemberIds = Array.isArray(opts.teamMemberIds)
    ? opts.teamMemberIds.map(Number).filter(Number.isFinite)
    : [];
  const milestoneId = Number.isFinite(Number(opts.milestoneId)) ? Number(opts.milestoneId) : false;
  const deadline = opts.deadline || false;
  const deadlineStart = opts.deadlineStart || null; // when set with deadlineEnd, each task gets its OWN deadline staggered across the period
  const deadlineEnd = opts.deadlineEnd || null;
  const periodLabel = opts.periodLabel || "";
  const seedDelayedCount = Number.isFinite(Number(opts.seedDelayed)) ? Number(opts.seedDelayed) : 0;
  const requestedTaskKeys = Array.isArray(opts.onlyTaskKeys) ? opts.onlyTaskKeys.map(String) : null;
  const requestedTaskCounts = requestedTaskKeys && requestedTaskKeys.reduce((counts, key) => {
    counts.set(key, (counts.get(key) || 0) + 1);
    return counts;
  }, new Map());
  const overdueDeadline = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);

  // Tasks arrive UNASSIGNED by default — the manager assigns employees (Assign Team panel).
  // Exception: the manager's DEFAULT named template ({stage: employeeId}) auto-assigns mapped stages;
  // fall back to the legacy per-manager auto-assign store ({stage: [ids]}). Explicit teamMemberIds wins.
  // New CRM round 4a (C9, Q81): `autoAssignCompanyId` is passed for CRM delivery rows only. There a null manager
  // never matches a null default (Number(null) is 0), and an auto-assignee must belong to the row's company.
  const companyScoped = Number(opts.autoAssignCompanyId) > 0;
  const namedDefault = companyScoped
    ? (asPositiveId(opts.managerId) ? namedTemplates.find((t) => asPositiveId(t.defaultForManagerId) === asPositiveId(opts.managerId)) : null)
    : Number.isFinite(managerId) ? namedTemplates.find((t) => Number(t.defaultForManagerId) === managerId) : null;
  let managerTemplate = namedDefault
    ? Object.fromEntries(Object.entries(namedDefault.stages || {}).map(([stage, uid]) => [stage, [Number(uid)]]))
    : {};
  if (companyScoped && namedDefault) {
    const companyId = Number(opts.autoAssignCompanyId);
    const candidates = [...new Set(Object.values(managerTemplate).flat().map(Number).filter((uid) => Number.isSafeInteger(uid) && uid > 0))];
    let allowed = new Set();
    let verified = true;
    if (candidates.length) {
      try {
        const users = await executeOdoo("res.users", "read", [candidates], { fields: ["company_ids"] });
        allowed = new Set((Array.isArray(users) ? users : [])
          .filter((u) => Array.isArray(u?.company_ids) && u.company_ids.map(Number).includes(companyId))
          .map((u) => Number(u.id)));
      } catch (error) {
        // Unverified assigns nobody: a task arriving unassigned is the documented default above.
        verified = false;
        console.error(`[crm] auto-assign company check failed for project ${projectId}:`, error.message);
      }
    }
    if (opts.assignReport) {
      if (!verified) opts.assignReport.assigneesUnverified = true;
      else for (const uid of candidates) if (!allowed.has(uid) && !opts.assignReport.skippedAssignees.includes(uid)) opts.assignReport.skippedAssignees.push(uid);
    }
    managerTemplate = Object.fromEntries(Object.entries(managerTemplate).map(([stage, ids]) => [stage, ids.filter((uid) => allowed.has(Number(uid)))]));
  }

  const createdTasks = [];
  let globalTaskIndex = 0;
  const stageEntries = Object.entries(template.stages);
  const totalTemplateTasks = stageEntries.reduce((sum, [, tks]) => sum + (Array.isArray(tks) ? tks.length : 0), 0);
  // Each task gets its OWN deadline staggered across the period (data-collection early in the month → review/closing late).
  const staggeredDeadline = (idx) => {
    if (!deadlineStart || !deadlineEnd || totalTemplateTasks <= 0) return null;
    const s0 = new Date(`${deadlineStart}T00:00:00Z`).getTime();
    const e = new Date(`${deadlineEnd}T00:00:00Z`).getTime();
    if (!Number.isFinite(s0) || !Number.isFinite(e)) return null;
    // Never schedule a freshly-created task in the PAST: if the period already started, stagger from TODAY
    // forward to the period end — so a project created mid-month gets sensible upcoming deadlines, not overdue ones.
    const todayMs = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").getTime();
    const s = Math.max(s0, todayMs);
    if (e <= s) return String(deadlineEnd); // period ends today / has passed → everything due at the period end
    return new Date(s + (e - s) * ((idx + 1) / (totalTemplateTasks + 1))).toISOString().slice(0, 10);
  };
  for (let s = 0; s < stageEntries.length; s++) {
    const [stageName, tasks] = stageEntries[s];
    // T1.4b: the template already knows whether this stage is the client's step or the firm's — hand it
    // down so the stage is classified at creation, before its first task exists.
    const stageId = await findOrCreateTaskStage(stageName, projectId, s * 10, templateStagePhase(template, stageName), { strict: opts.strictStages === true });
    // C8: a CRM delivery row never gets a task with stage_id false.
    if (opts.strictStages === true && !stageId) throw deliveryError("STAGE_UNAVAILABLE", `Task stage "${stageName}" has no id in project ${projectId}.`);
    const autoEmployees = (Array.isArray(managerTemplate[stageName]) ? managerTemplate[stageName] : [])
      .map(Number).filter(Number.isFinite);
    const stageAssignees = teamMemberIds.length ? teamMemberIds : autoEmployees;

    for (const task of tasks) {
      const taskObj = typeof task === "string" ? { name: task, requires: REQ_MSG } : task;
      const requires = REQ_TYPES.includes(taskObj.requires) ? taskObj.requires : REQ_MSG;
      const badge = REQUIREMENT_BADGE[requires] || REQUIREMENT_BADGE[REQ_MSG];
      const taskName = `${badge} ${taskObj.name}`;
      const taskKey = monthlyTemplateTaskKey(stageName, taskName);
      const taskIndex = globalTaskIndex++;
      if (requestedTaskCounts) {
        const remaining = requestedTaskCounts.get(taskKey) || 0;
        if (!remaining) continue;
        requestedTaskCounts.set(taskKey, remaining - 1);
      }
      const reqText = requires === REQ_DOC ? "a document upload" : requires === REQ_EITHER ? "a message or a document" : "a message";
      const reqLine = `Requires: ${badge} ${reqText} before completion.`;
      const descLines = [];
      if (periodLabel) descLines.push(`Period: ${periodLabel}`);
      else if (template.recurring) descLines.push("Recurring task", "Frequency: Monthly");
      descLines.push(`Template: ${templateName}`, reqLine);
      const isDelayed = taskIndex < seedDelayedCount;
      // Average estimated effort per task (hours). Document tasks take longer than message tasks.
      // Stored on Odoo's project.task.allocated_hours so the Insights "Est / Worked / Left" columns are real.
      const allocatedHours = requires === REQ_DOC ? 4 : requires === REQ_EITHER ? 3 : 2;
      const values = {
        name: taskName,
        project_id: projectId,
        priority: "1", // default Normal (Odoo native priority: 0=Low 1=Normal 2=High 3=Critical)
        stage_id: stageId || false,
        // Always set explicitly: template employees, or EMPTY (Odoo otherwise auto-assigns the
        // project manager). Empty forces the manager to assign an employee via Assign Team.
        user_ids: [[6, 0, stageAssignees]],
        date_deadline: isDelayed ? overdueDeadline : (staggeredDeadline(taskIndex) || deadline),
        allocated_hours: allocatedHours,
        description: descLines.join("\n")
      };
      if (milestoneId) values.milestone_id = milestoneId;
      Object.keys(values).forEach((key) => values[key] === undefined && delete values[key]);
      const taskId = await executeOdoo("project.task", "create", [values]);
      createdTasks.push({ id: taskId, name: values.name, stage: stageName, requires, recurring: Boolean(template.recurring), delayed: isDelayed, assigned: stageAssignees.length > 0, milestoneId: milestoneId || null });
    }
  }
  return createdTasks;
}

async function fetchOdooContacts() {
  const contacts = await searchReadOdoo("res.partner", [["is_company", "=", true]], ["id", "name", "email", "phone", "parent_id", "customer_rank", "supplier_rank", "is_company", "company_id"], {
    limit: 50,
    order: "write_date desc"
  });
  return contacts.map(normalizeOdooPartner);
}

async function fetchOdooInvoices() {
  const invoices = await searchReadOdoo("account.move", [["move_type", "in", ["out_invoice", "out_refund"]]], ["id", "name", "ref", "partner_id", "invoice_date", "invoice_date_due", "amount_total", "amount_residual", "currency_id", "payment_state", "state", "company_id"], {
    limit: 50,
    order: "invoice_date desc"
  });
  return invoices.map(normalizeOdooInvoice);
}

async function fetchOdooProjects() {
  const projects = await searchReadOdoo("project.project", [], ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id"], {
    limit: 200,
    order: "write_date desc"
  });
  // The manager rides on the PROJECT ROW rather than on a new endpoint, deliberately. /data's scope
  // filter narrows payload.projects through one seam (`payload.projects.filter((p) => visible(p.id))`),
  // so attaching it here means a scoped role can only ever learn the manager of a project Stage 1
  // already lets them see — no new route, no new STAFF_READ_ALLOWED entry, and no second place where
  // scoping could be forgotten. Every prior stage found its leak on exactly this kind of read-path
  // addition, and the cheapest way not to add one is not to add a surface.
  return projects.map((p) => ({ ...normalizeOdooProject(p), managerId: projectManagerId(p.id) }));
}

async function fetchOdooTasks() {
  const tasks = await searchReadOdoo("project.task", [["project_id", "!=", false]], ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "priority", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id", "company_id"], {
    limit: 2000,
    order: "write_date desc"
  });
  return tasks.map(normalizeOdooTask);
}

async function fetchOdooMilestones() {
  const milestones = await searchReadOdoo("project.milestone", [], ["id", "name", "project_id", "deadline", "is_reached", "reached_date", "task_ids", "sequence"], {
    limit: 1000,
    order: "deadline asc, sequence asc"
  });
  return milestones.map(normalizeOdooMilestone);
}

async function fetchOdooTaskStages() {
  // R-3d — `project_ids` comes back too, because stage ids are PER PROJECT. Without it the browser cannot
  // tell which project a stage belongs to, and its picker offered a deduped union across every project —
  // options the server resolves within the task's own project and 404s otherwise. The picker was offering
  // choices it would always refuse. (Client payloads withhold taskStages entirely, so this adds no
  // client-visible field; it is staff data only.)
  const stages = await searchReadOdoo("project.task.type", [], ["id", "name", "sequence", "project_ids"], {
    limit: 100,
    order: "sequence asc"
  });
  return stages.map((stage) => ({
    id: stage.id,
    name: stage.name || `Stage ${stage.id}`,
    sequence: stage.sequence || 0,
    projectIds: Array.isArray(stage.project_ids) ? stage.project_ids.map(Number) : []
  }));
}

async function fetchOdooRecurringTasks() {
  const tasks = await searchReadOdoo("project.task", [["recurring_task", "=", true]], ["id", "name", "stage_id", "project_id", "user_ids", "date_deadline", "recurring_task", "recurrence_id", "priority", "description"], {
    limit: 500,
    order: "date_deadline asc"
  });
  return tasks.map(normalizeOdooTask);
}

async function fetchOdooRecurrences() {
  try {
    const recurrences = await searchReadOdoo("project.task.recurrence", [], ["id", "repeat_interval", "repeat_unit", "repeat_type", "repeat_until"], {
      limit: 300
    });
    return recurrences.map((recurrence) => ({
      id: recurrence.id,
      repeatInterval: recurrence.repeat_interval || 1,
      repeatUnit: recurrence.repeat_unit || "month",
      repeatType: recurrence.repeat_type || "",
      repeatUntil: recurrence.repeat_until || ""
    }));
  } catch (error) {
    if (/doesn't exist|not found|Unknown model/i.test(error.message)) return [];
    throw error;
  }
}

async function fetchOdooUsers() {
  const users = await searchReadOdoo("res.users", [["active", "=", true]], ["id", "name", "login", "image_128", "groups_id", "company_id", "company_ids", "share"], {
    limit: 500,
    order: "name asc"
  });
  const groupIds = [...new Set(users.flatMap((user) => user.groups_id || []))];
  let groupsById = new Map();
  if (groupIds.length) {
    try {
      const groups = await executeOdoo("res.groups", "read", [groupIds], {
        fields: ["id", "name", "category_id"]
      });
      groupsById = new Map(groups.map((group) => [group.id, {
        id: group.id,
        name: group.name || "",
        category: odooName(group.category_id)
      }]));
    } catch (error) {
      console.error("Odoo group metadata fetch failed:", error.message);
    }
  }

  return users.map((user) => ({
    id: user.id,
    name: user.name || user.login || `User ${user.id}`,
    login: user.login || "",
    image: user.image_128 || "",
    companyId: Array.isArray(user.company_id) ? user.company_id[0] : null,
    company: odooName(user.company_id),
    companyIds: user.company_ids || [],
    share: Boolean(user.share), // Q9/Q10: portal/external user — isolate from internal roles + the staff persona list
    groups: (user.groups_id || []).map((groupId) => groupsById.get(groupId)).filter(Boolean),
    isAdmin: (user.groups_id || []).some((groupId) => {
      const group = groupsById.get(groupId);
      return /administration/i.test(group?.category || "") || /access rights|settings|administrator/i.test(group?.name || "");
    })
  }));
}

// Companies, departments, and HR employees — for the dashboard's company switcher + org chart.
async function fetchOdooCompanies() {
  try {
    return (await searchReadOdoo("res.company", [], ["id", "name", "parent_id"], { limit: 50, order: "sequence asc, id asc" }))
      .map((c) => ({ id: c.id, name: c.name || "", parentId: Array.isArray(c.parent_id) ? c.parent_id[0] : null }));
  } catch (error) { console.error("Odoo companies fetch failed:", error.message); throw error; }
}
async function fetchOdooDepartments() {
  try {
    return (await searchReadOdoo("hr.department", [], ["id", "name", "company_id", "parent_id", "manager_id"], { limit: 200, order: "company_id, name" }))
      .map((d) => ({ id: d.id, name: d.name || "", companyId: Array.isArray(d.company_id) ? d.company_id[0] : null, parentId: Array.isArray(d.parent_id) ? d.parent_id[0] : null, managerId: Array.isArray(d.manager_id) ? d.manager_id[0] : null }));
  } catch (error) { console.error("Odoo departments fetch failed:", error.message); throw error; }
}
async function fetchOdooEmployees() {
  try {
    return (await searchReadOdoo("hr.employee", [["active", "=", true]], ["id", "name", "job_title", "work_email", "department_id", "company_id", "parent_id", "user_id"], { limit: 500, order: "name asc" }))
      .map((e) => ({
        id: e.id, name: e.name || "", jobTitle: e.job_title || "", email: e.work_email || "",
        departmentId: Array.isArray(e.department_id) ? e.department_id[0] : null,
        department: odooName(e.department_id),
        companyId: Array.isArray(e.company_id) ? e.company_id[0] : null,
        company: odooName(e.company_id),
        managerId: Array.isArray(e.parent_id) ? e.parent_id[0] : null,
        userId: Array.isArray(e.user_id) ? e.user_id[0] : null,
      }));
  } catch (error) { console.error("Odoo employees fetch failed:", error.message); throw error; }
}

// T1.6-a5 — the id of mail.mt_comment, the subtype for messages meant to be SEEN by the record's
// followers (the portal's own posts set subtype_xmlid: "mail.mt_comment"; see postKwargs).
//
// Resolved by XMLID, deliberately: subtype NAMES are translated ("Note" is "Notiz" on a German install)
// and subtype IDS are per-database, so matching on either is a check that works until it quietly does
// not. check_object_reference is the same mechanism already used for base.group_portal below.
async function publicCommentSubtypeId() {
  const cached = cachedOdooValue("subtype:mail.mt_comment", 60 * 60 * 1000);
  if (Number.isFinite(cached)) return cached;
  try {
    const ref = await executeOdoo("ir.model.data", "check_object_reference", ["mail", "mt_comment"]);
    const id = Array.isArray(ref) ? Number(ref[1]) : NaN;
    if (!Number.isFinite(id)) return null;
    return setCachedOdooValue("subtype:mail.mt_comment", id);
  } catch (_) {
    return null; // failures are NOT cached — a transient outage must not pin "unclassifiable" for an hour
  }
}

// `publicOnly` is passed for CLIENT callers. Odoo's mail.mt_note is the subtype whose entire purpose is
// to be invisible to portal users — it is where staff write candidly BECAUSE it is private — and this
// function fetched subtype_id and then discarded it, so every internal log note on a task went to the
// client along with the conversation. Same leak, same data class, as the one closed on the CRM activity
// feed; this is the other chatter route.
//
// An ALLOWLIST (only mt_comment survives) rather than "exclude notes": it also drops Odoo's tracking
// notifications, which narrate internal field changes, and anything a future Odoo version adds.
//
// The public/internal predicate is pushed into the ODOO DOMAIN, not applied in JS afterwards (T1.6-b,
// UID 1253). Filtering after the query spent `limit: 30` on the UNFILTERED thread, so a client's view was
// "public comments among the newest 30 overall" — a task with 30 internal notes newer than the client's
// own comment rendered as an EMPTY thread. Empty and withheld look identical to the person who needs to
// act, which is the silent-omission failure this workstream exists to stop. With the predicate in the
// domain, the limit applies to the newest 30 PUBLIC comments — the client's own conversation cannot be
// pushed off the end by internal noise.
async function fetchOdooMessages(model, recordId, { publicOnly = false } = {}) {
  const domain = [["res_id", "=", Number(recordId)], ["model", "=", model]];
  if (publicOnly) {
    const commentSubtype = await publicCommentSubtypeId();
    if (commentSubtype === null) {
      // FAIL CLOSED, and say so. A thread we cannot classify must not be handed to a client — the same
      // rule the phase model applies to a stage it cannot resolve. Withholding a conversation is a
      // visible, recoverable annoyance; disclosing an internal note is neither.
      console.error("[portal] could not resolve mail.mt_comment — withholding the whole thread rather than guessing which entries are internal.");
      return [];
    }
    domain.push(["message_type", "=", "comment"], ["subtype_id", "=", commentSubtype]);
  }
  const messages = await searchReadOdoo("mail.message", domain, ["id", "author_id", "date", "body", "message_type"], {
    limit: 30,
    order: "date desc"
  });
  return messages.map((message) => ({
    id: message.id,
    author: odooName(message.author_id) || "Odoo",
    date: message.date || "",
    // UID 1335, the client-facing half. The old stripper deleted the span between a client's `<` and
    // their next `>`: a submitted `profit<revenue this quarter and margin>10% overall` came back as
    // `profit 10% overall`. chatterBodyText cannot do that — message_post stores those brackets as
    // `&lt;`/`&gt;`, which are not tag-shaped, and the decode returns them verbatim.
    body: chatterBodyText(message.body),
    type: message.message_type || "comment"
  }));
}

// Resolve a res.users id → its res.partner id, so chatter messages can be attributed to the
// acting dashboard user instead of the admin API session. Cached. Returns null if unresolved.
async function partnerIdForUser(userId) {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) return null; // 0/null/negative aren't real user ids — don't query (Odoo read of id 0 errors)
  const cacheKey = `partner:${uid}`;
  const cached = cachedOdooValue(cacheKey);
  if (cached !== null && cached !== undefined) return cached;
  try {
    const [user] = await executeOdoo("res.users", "read", [[uid]], { fields: ["partner_id"] });
    const pid = Array.isArray(user?.partner_id) ? user.partner_id[0] : null;
    return setCachedOdooValue(cacheKey, pid);
  } catch (_) { return null; }
}

// Authorization: an internal user may only write to (message/upload/complete) a task they are
// assigned to; a caller holding assignEmployees (managers / leadership) bypasses that. FAILS CLOSED.
// Three holes have been closed here, all the SAME class — the server trusting a client-supplied
// field instead of deriving authority from the authenticated session:
//   • a missing/non-numeric actorId (the client-portal case) returned true, letting a client write
//     to ANY task. Client-role callers are now denied outright, and a missing/non-numeric actorId
//     denies. Legit portal writes return once T1 adds real client↔task authorization.
//   • `actorIsManager` was read from the REQUEST BODY, so {actorIsManager:true} on any request
//     bought manager authority. It is now derived from the session via accountCan, and the parameter
//     is REMOVED rather than ignored, so no future call site can pipe the body value back in.
//   • read errors deny (was "allow").
// Resolve the AUTHENTICATED account to its Odoo res.users id. Guards that compare a caller against
// Odoo assignees must resolve the caller HERE, never from a body field — a caller can put any id in
// the body. Cached per email for the process lifetime.
//
// A miss (null) is not a failure to fail closed on: assignee ids ARE Odoo user ids, so an account
// with no Odoo user can never appear in an assignee list. For such a caller an assignee-comparison is
// vacuous, and treating it as "deny" would lock legitimate approvers out for having no Odoo login.
// The CAPABILITY check is what authorises; this only sharpens the self-approval rule.
// Match keys MIRROR the client's account→Odoo-user merge (App.jsx: login === account.email, else
// name === account.name). Resolving on email alone would deny task writes to staff whose Odoo login
// differs from their dashboard email — people the client happily resolves via the name fallback.
// `=ilike` is case-insensitive EXACT (not `ilike`, which is substring and would match across people);
// % and _ are escaped because =ilike still honours them as wildcards.
// A name match must be UNIQUE: two employees sharing a name is the one case where this fallback could
// hand A the identity of B, so an ambiguous match resolves to null rather than to a guess.
const odooUidByAccountKey = new Map();
// WHY THE RESOLUTION FAILED IS PART OF THE ANSWER (R-1b).
//
// Returning a bare uid-or-null collapses four different situations into one, and the UI cannot show
// what it cannot distinguish. They are not interchangeable — each has a different remedy, and one of
// them is a state in which the account's own session is already being denied task writes:
//
//   resolved    a unique res.users matched. Normal.
//   unmatched   the queries ran and matched nobody. actorTaskWriteDenial fails closed on this account, so
//               the person can sign in and then not post, upload or complete on their own task.
//               Remedy: make res.users.login equal the account email.
//   ambiguous   two or more matched, so binding would be picking a person. Also denied, but the remedy
//               is the opposite — disambiguate the duplicates, do not create anything.
//   unavailable Odoo could not be reached. We do not KNOW the link state, and rendering it as "not
//               linked" would be asserting a fact we do not have.
//
// The uid half is unchanged, so every existing caller keeps working through the wrapper below.
async function odooUserLinkForAccount(account) {
  const email = String(account?.email || "").trim().toLowerCase();
  const name = String(account?.name || "").trim();
  const cacheKey = `${email}|${name.toLowerCase()}`;
  if (!email && !name) return { uid: null, status: "unmatched" }; // nothing to resolve against
  if (odooUidByAccountKey.has(cacheKey)) return { uid: odooUidByAccountKey.get(cacheKey), status: "resolved" };
  const escape = (value) => value.replace(/([\\%_])/g, "\\$1");
  let uid = null;
  let status = "unmatched";
  try {
    // `limit: 2` is what makes ambiguity detectable: one row is a match, two means "at least two" and
    // the query stops there rather than counting a set we would refuse to use anyway.
    if (email) {
      const byLogin = await executeOdoo("res.users", "search_read", [[["login", "=ilike", escape(email)]]], { fields: ["id"], limit: 2 });
      if (Array.isArray(byLogin) && byLogin.length === 1) { uid = Number(byLogin[0].id); status = "resolved"; }
      else if (Array.isArray(byLogin) && byLogin.length > 1) status = "ambiguous";
    }
    if (uid === null && status !== "ambiguous" && name) {
      const byName = await executeOdoo("res.users", "search_read", [[["name", "=ilike", escape(name)]]], { fields: ["id"], limit: 2 });
      if (Array.isArray(byName) && byName.length === 1) { uid = Number(byName[0].id); status = "resolved"; }
      else if (Array.isArray(byName) && byName.length > 1) status = "ambiguous";
    }
  } catch (err) {
    console.error("odooUserLinkForAccount failed:", err.message);
    // deliberately NOT cached — a transient Odoo error must not pin this account, and "we could not
    // ask" is reported as itself rather than as "there is nobody".
    return { uid: null, status: "unavailable" };
  }
  if (Number.isFinite(uid)) odooUidByAccountKey.set(cacheKey, uid);
  return { uid, status };
}
// The uid alone, for the guards that only need to know WHO. A wrapper, not a second copy: two
// functions resolving identity by their own rules is the drift this workstream keeps closing, and the
// authority for "which Odoo user is this account" has to be one place.
//
// Caching lives in odooUserLinkForAccount and caches ONLY a resolved id. Caching a failure was a real
// deploy hazard once the SoD check began failing closed on it: the 403 tells the operator to link the
// account, but a cached null has no invalidation, so linking it would change nothing until the process
// restarted — the prescribed remedy would appear not to work, which invites rolling back the control
// instead of fixing the account. An unresolved lookup is one cheap search_read and self-heals.
async function odooUserIdForAccount(account) {
  return (await odooUserLinkForAccount(account)).uid;
}

// ── STAFF VISIBILITY SCOPE (RBAC Stage 1) ────────────────────────────────────────────────────────
// Wave 2 inverted the default for CLIENT callers. This does the same for STAFF, because until now the
// authorization model was a client-vs-staff BINARY with no notion of "which staff member":
// clientDefaultDeny opens with `if (roleKey !== "client") return next()`, and every per-record helper
// short-circuits `true` for staff. So /data shipped the firm-wide dataset to an employee, who then hid
// most of it in the browser. Hiding is not enforcing — the payload was on the wire either way.
//
// THE ADMIN EXEMPTION IS MANDATORY, NOT AN OPTIMISATION. Measured against live data: the admin account
// owns 0 of 7 projects and holds 0 assigned tasks, so an ownership filter without an exemption blanks
// the administrator's dashboard completely. It is a NAMED LIST rather than a rank test on purpose —
// rank is editable from Settings → Positions (see ROLE_RANK), and a boundary must not be reachable
// from the UI it governs.
const isFirmWideRole = (account) => isExactAdministrator(account) || accountCan(account, "firmWideAccess");

// A manager's projects. INTERIM: the approved model says a manager sees "their clients' projects
// (including senior-owned ones)", which requires a client→manager assignment. That link DOES NOT EXIST
// in live data — 0 of 7 client partners carry a salesperson and there are 0 crm.lead records — so this
// stands in for it by keying on the project's own manager field. CHANGE HERE when the CRM data lands.
// It fails VISIBLY, not silently: once a manager assigns a senior as owner, project.user_id moves to
// the senior and the manager loses sight of that project — a noticeable, reportable bug, never a quiet
// cross-client leak. (Verified today: no manager holds an assigned task outside a project they own, so
// owned-only and owned∪assigned are currently identical for all three managers.)
async function managerProjectIds(uid) {
  const owned = await searchReadOdoo("project.project", [["user_id", "=", uid]], ["id"], { limit: 500 });
  return new Set(owned.map((p) => Number(p.id)));
}

// The one scoping primitive. Returns the sentinel "ALL" or a Set of visible project ids.
async function visibleProjectIds(account) {
  // UID 1739 — the exact Administrator role is firm-wide even when legacy account metadata or the
  // Odoo default company names only one legal entity. Other firm-wide-capability roles remain bounded
  // to their account company; capability possession never impersonates the Administrator identity.
  if (isExactAdministrator(account)) return "ALL";
  if (isFirmWideRole(account) && Number(account?.companyId)) {
    try {
      const companyProjects = await searchReadOdoo("project.project", [["company_id", "=", Number(account.companyId)]], ["id"], { limit: 2000 });
      return new Set(companyProjects.map((row) => Number(row.id)));
    } catch (err) { console.error("company-wide project scope failed:", err.message); return new Set(); }
  }
  const uid = await odooUserIdForAccount(account);
  // FAIL CLOSED. All 11 live accounts resolve today so this starves nobody; if a future account cannot
  // be linked, a blank dashboard is a reportable failure, whereas treating "I don't know who you are"
  // as "show them everything" is precisely the defect this commit removes.
  if (!Number.isFinite(uid)) return new Set();
  try {
    // AWAITED deliberately. Returning the promise un-awaited puts the rejection OUTSIDE this try, so an
    // Odoo outage escaped the catch below and a manager got HTTP 500 instead of the graceful empty set
    // the comment promises. `return await` inside try/catch is not redundant here — it is the catch.
    // Basic staff gain project visibility only through an assigned task. Owner-visible projects are a
    // senior capability: the same owner-power bundle that permits scheduling and approval on that
    // project. This prevents an accidental Odoo owner value from widening a basic account's roster.
    const ids = accountCan(account, "assignEmployees") ? await managerProjectIds(uid) : new Set();
    // Projects reached through an assigned task. Task assignment grants PROJECT visibility rather than
    // task-level visibility, because §2 of the model gives an employee ALL tasks in a project they are
    // on (acting is separately restricted to their own — that is Stage 2, not visibility).
    const assigned = await searchReadOdoo("project.task", [["user_ids", "in", [uid]]], ["project_id"], { limit: 2000 });
    for (const t of assigned) {
      const pid = Array.isArray(t.project_id) ? Number(t.project_id[0]) : null;
      if (pid) ids.add(pid);
    }
    // CRM Project Manager is a stable dashboard-account assignment and remains distinct from the Odoo
    // project owner. It grants visibility, closing eligibility and no foreign-project owner powers.
    for (const eng of engagements) if (Number(projectManagerAccountId(eng.projectId)) === Number(account?.id) && eng.projectId) ids.add(Number(eng.projectId));
    // Ticket 1866: the closing's Project Manager from the new CRM, for this month and the one being closed.
    for (const eng of engagements) {
      if (!eng.projectId) continue;
      if ([ymCurrent(), ymAdd(ymCurrent(), -1)].some((ym) => closingPmAccountId(eng.projectId, ym, account?.companyId) === Number(account?.id))) ids.add(Number(eng.projectId));
    }
    if (Number(account?.companyId) && ids.size) {
      const projectRows = await executeOdoo("project.project", "read", [[...ids]], { fields: ["company_id"] });
      const allowed = new Set(projectRows.filter((row) => Array.isArray(row.company_id) && Number(row.company_id[0]) === Number(account.companyId)).map((row) => Number(row.id)));
      for (const id of [...ids]) if (!allowed.has(id)) ids.delete(id);
    }
    return ids;
  } catch (err) {
    console.error("visibleProjectIds failed:", err.message);
    return new Set(); // fail closed on RPC error — never widen on failure
  }
}

// Per-REQUEST memo. A single /data call would otherwise re-run these searches for several sections.
// Deliberately never cached across requests: a reassignment must take effect on the next page load.
async function requestScope(req) {
  if (!req.__visibleProjects) req.__visibleProjects = await visibleProjectIds(req.account);
  return req.__visibleProjects;
}
const scopeAllows = (scope, projectId) => scope === "ALL" || (Number.isFinite(Number(projectId)) && scope.has(Number(projectId)));

// The CLIENTS behind the caller's visible projects — "your clients" means the clients of the projects
// you can see. Contacts and engagements are client-axis reads rather than project rows, so they scope
// through here rather than through scopeAllows.
//
// Ids are the real key; names are a documented fallback ONLY because engagement.clientId is null for
// every record in this store today (T1 added the slot but never backfilled it). Matching on a name is
// the hazard T1 removed from the client boundary, so it is confined to the one field that still needs
// it, is exact + case-folded, and disappears the moment clientId is backfilled.
async function visibleClients(req) {
  if (req.__visibleClients) return req.__visibleClients;
  const scope = await requestScope(req);
  if (scope === "ALL") { req.__visibleClients = "ALL"; return "ALL"; }
  let out = { ids: new Set(), names: new Set() };
  if (scope.size) {
    try {
      const rows = await executeOdoo("project.project", "read", [[...scope]], { fields: ["partner_id"] });
      for (const p of rows) {
        if (!Array.isArray(p.partner_id)) continue;
        out.ids.add(Number(p.partner_id[0]));
        // AUD-R6-F-12. `partner_id[1]` is the many2one DISPLAY name — for a child partner Odoo renders
        // it as "Parent, Child", not "Child" — while every set this is compared against is built from
        // `res.partner.name`. Comparing the two is the same defect as comparing a raw needle against a
        // JSON-escaped haystack, one level up. Both sides go through containmentKey now, and the
        // authoritative key is resolved from the ROSTER BY ID below, which is the same field the other
        // side reads. The display key is retained as well, because it is an exact match against values
        // that are themselves display names, and because the roster read can fail while this must not.
        out.names.add(containmentKey(p.partner_id[1]));
      }
      try {
        const roster = await clientRosterRows();
        for (const r of roster) if (out.ids.has(r.id)) out.names.add(r.key);
      } catch (err) {
        // Not fatal: the id set is unaffected and the display keys still stand. Over-refusal, disclosed.
        console.error("visibleClients could not resolve roster names by id:", err.message);
      }
    } catch (err) {
      console.error("visibleClients failed:", err.message);
      out = { ids: new Set(), names: new Set() }; // fail closed
    }
  }
  out.names.delete("");
  req.__visibleClients = out;
  return out;
}

// Shared by the engagement write routes. A write can legitimately succeed while its ECHO still
// discloses a client the caller may not see — and because Stage 1's boundary is GET-only, no
// middleware inspects these replies. Firm-wide callers get the record; a scoped caller gets it only
// when the engagement belongs to one of their visible clients, and otherwise a bare acknowledgement
// that confirms the write without naming the client. Deliberately still 200: turning it into a 403
// would make the response itself an existence oracle, which is the thing being closed.
// Every client company name the caller may NOT see, lowercased. Used to redact free-prose surfaces
// where the client cannot be resolved structurally. Returns null when the roster cannot be determined —
// the caller MUST treat null as "withhold everything". Fail-open here would mean "redact nothing",
// which is the leak, so the ambiguity is resolved in the handler rather than hidden behind an empty set.
// The client roster changes rarely but this redaction runs on every audit-log read, so it is cached
// process-wide for a minute rather than re-queried per request. A stale entry is harmless in the safe
// direction: a newly-added client is briefly absent from the foreign set, and a removed one is briefly
// still in it — the second over-redacts, never under-redacts. Kept short so a genuinely new client is
// covered quickly.
const CLIENT_ROSTER_TTL_MS = 60_000;
const CLIENT_ROSTER_MAX = 500;
let clientRosterCache = { at: 0, rows: null };
// "EMPTY" IS A FAILURE VALUE, NOT A BENIGN ONE (AUD-R6-F-4).
//
// This function's own comment promised that an unreadable roster resolves to null so the handler
// withholds everything, and four of five forced inputs did land on deny. The fifth did not, and it needed
// no error at all: searchReadOdoo intersects the requested field list against fields_get and SILENTLY
// DROPS what is missing, so a res.partner metadata read that succeeds WITHOUT a `name` key narrows the
// query to ["id"], every roster row comes back nameless, .filter(Boolean) empties the Set, and the
// handler then withholds nothing and affirms `withheld: 0`. Nothing is logged. A gate whose empty input
// lands on allow is not a gate, and four of five inputs landing correctly is not four fifths of a gate.
//
// Three distinct failures are now separated from the one benign case, and each is raised rather than
// returned, because a caller cannot mistake a throw for a roster:
//   • metadata that cannot carry a name  — asserted before the query, not filtered after it
//   • a row that came back without one   — named-row count against row count
//   • a roster longer than the bound     — an unbounded query is not a roster; a limit that can cut the
//                                          needle set silently is the same defect with a later trigger
// Only "the firm genuinely has no client companies" reaches the caller as an empty set, and in that case
// withholding nothing is correct, because there is no foreign client to withhold.
async function clientRosterRows() {
  if (clientRosterCache.rows && Date.now() - clientRosterCache.at < CLIENT_ROSTER_TTL_MS) return clientRosterCache.rows;
  const available = await getOdooFields("res.partner");
  if (!available || !available.name) throw new Error("res.partner metadata does not report a `name` field — the client roster cannot be read.");
  // One row MORE than the bound, so truncation is detected rather than assumed absent.
  const rows = await executeOdoo("res.partner", "search_read", [[["is_company", "=", true]]], { fields: ["id", "name"], limit: CLIENT_ROSTER_MAX + 1 });
  if (!Array.isArray(rows)) throw new Error("The client roster read did not return a list.");
  if (rows.length > CLIENT_ROSTER_MAX) throw new Error(`more than ${CLIENT_ROSTER_MAX} client companies exist, so the roster is truncated and cannot decide what to withhold`);
  // Keyed through containmentKey HERE, at the one place the roster is built, so the needle side and the
  // haystack side cannot be produced by two encodings again (AUD-R5-B-3).
  const out = rows.map((r) => ({ id: Number(r.id), key: containmentKey(r.name) }));
  const named = out.filter((r) => r.key);
  if (named.length < out.length) throw new Error(`${out.length - named.length} client compan(ies) returned without a usable name — the roster is incomplete, so it cannot decide what to withhold`);
  clientRosterCache = { at: Date.now(), rows: out };
  return out;
}
// THE ONE NORMALISER FOR CONTAINMENT CHECKS (AUD-R5-B-3).
// Both sides of every containment test go through this and nothing else. The rule the previous version
// broke: a redaction predicate whose two inputs are encoded by different functions is not a redaction
// predicate. It compared a raw client name against JSON.stringify(entry), and JSON escapes — so a
// client called Beta "Industries" Ltd never matched its own record and the name leaked.
function containmentKey(value) {
  return denyRecordControls(String(value ?? ""))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
// The record's DATA, never its schema (AUD-R5-B-4). Serialising an object put its KEY NAMES into the
// haystack, so a client company named Task or System matched every entry and emptied the caller's feed.
// A field name is not evidence about a client. This walks values only, so a field added later is still
// covered without the field name ever becoming evidence.
//
// NO REDACTION DECISION MAY BE INFLUENCED BY A TOKEN THE RECORD'S AUTHOR DID NOT AUTHOR (AUD-R6-F-6).
// Fixing the key-name axis left the controlled-vocabulary VALUE axis open, and it is the same defect:
// a system-authored constant is not evidence about a client any more than a field name is. Measured on
// the wire, each of these cost a scoped manager seven of nine of their OWN entries, from ordinary data
// entry and with no attacker: a client named `Task` matched an entry's `category` VALUE; `Staff` matched
// `facts.clearedApproval.source`; `Request` matched the fixed `origin` string; `System` matched the
// actor fallback. Those four values are asserted BY THIS SERVER, so they are dropped from the haystack
// by identity — exact match, not substring, so a company called `Task Force Ltd` still matches a message
// that names it.
const SYSTEM_AUTHORED_LEAF_VALUES = new Set(["staff", "client", "unknown", "system", "request body at submit-completion"]);
const LEAF_WALK_MAX_DEPTH = 8;
// The walk reports its OWN bound (AUD-R6-N-6). The previous comment said "to any depth" and the code
// stopped at 8, so a name nested deeper was never a leaf, never a hit, and the entry was RETURNED with
// `withheld: 0` — a traversal described as exhaustive that silently resolved to disclose. An unwalkable
// record is an unclassifiable record, and the handler withholds it.
function stringLeaves(value, { skipValues = null } = {}) {
  const leaves = [];
  let walkTruncated = false;
  const walk = (v, depth) => {
    if (v == null) return;
    if (depth > LEAF_WALK_MAX_DEPTH) { walkTruncated = true; return; }
    if (typeof v === "string") {
      if (!skipValues || !skipValues.has(v.trim().toLowerCase())) leaves.push(v);
      return;
    }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (typeof v === "object") { for (const x of Object.values(v)) walk(x, depth + 1); return; }
  };
  walk(value, 0);
  return { leaves, walkTruncated };
}
// A BOUND IS PART OF AN ENCODING (AUD-R6-F-11). containmentKey normalises and lower-cases but does not
// truncate; the leaf it is compared against was written through neutraliseForLedger, which cuts at 300
// code points (200 inside `facts`) and marks the cut with U+2026. So a long company name that lands past
// the cut survives in the record only as a PREFIX of itself, the needle never matches its own record, and
// the response says `withheld: 0` over 57 characters of a foreign client's name on the wire.
//
// A truncated leaf cannot be cleared, because the text that would have decided it is not there. Rather
// than guess with prefix matching — which would have to pick a length, and a wrong one either leaks or
// locks out — the entry is treated as UNCLASSIFIABLE and withheld, the same resolution the depth bound
// and the unreadable roster now take. Over-refusal is confined to entries whose message actually reached
// the bound, and it is disclosed with its own reason.
function leafWasTruncated(leaf) {
  const cps = Array.from(String(leaf ?? ""));
  return cps[cps.length - 1] === "…" && (cps.length === LEDGER_MESSAGE_MAX || cps.length === LEDGER_FACTS_MAX);
}

// AUD-R6-F-12. The difference used to be taken on NAMES: `visibleClients` derives the caller's own
// clients from `project.project.partner_id[1]`, which in Odoo is the many2one DISPLAY name — for a child
// partner that is "Parent, Child", not "Child" — while the roster carries `res.partner.name`. Two
// encodings again, one level up from the containment filter the last round fixed, and a plain Set.has
// across them: a staff member whose client is a child partner had their OWN client classified foreign and
// their own entries withheld. The difference is now taken on IDS, which are the same value on both sides
// by construction and need no normaliser at all.
async function foreignClientNames(req) {
  if (req.__foreignClientNames !== undefined) return req.__foreignClientNames;
  const clients = await visibleClients(req);
  if (clients === "ALL") { req.__foreignClientNames = new Set(); return req.__foreignClientNames; }
  let out = null;
  try {
    const roster = await clientRosterRows();
    out = new Set(roster.filter((r) => !clients.ids.has(r.id)).map((r) => r.key));
  } catch (err) {
    console.error("foreignClientNames failed:", err.message);
    out = null; // unknown roster ⇒ the handler withholds
  }
  req.__foreignClientNames = out;
  return out;
}

async function callerMaySeeEngagement(req, eng) {
  const clients = await visibleClients(req);
  if (clients === "ALL") return true;
  if (!eng) return false;
  return clients.ids.has(Number(eng.clientId))
    // AUD-R6-F-12's untested sibling: one normaliser on both sides here too.
    || clients.names.has(containmentKey(eng.clientName));
}

// D3 (audit): "not found" and "exists but not yours" must be the SAME answer. Returning 404 for a
// missing id and 200-with-a-withheld-body for a foreign one made the STATUS CODE the oracle — the body
// was withheld and the id was still confirmed. My Stage 1.1 comment argued that a 200 avoided an
// existence oracle; it did, on that branch, while the sibling 404 handed it straight back. That is what
// testing a route in isolation misses: the leak lived in the pair, not in either half.
//
// One helper, used for BOTH branches, so they cannot drift apart again.
function engagementNotFound(res) {
  res.status(404).json({ error: "Engagement not found." });
}

async function scopedEngagementEcho(req, eng, materialized) {
  const pub = publicEngagement(eng, req.account?.companyId);
  if (await callerMaySeeEngagement(req, eng)) return { source: "server", engagement: pub, materialized };
  // Defence in depth only: the write routes now refuse a foreign engagement before mutating, so this
  // branch should be unreachable. Kept so a future route that echoes an engagement cannot leak one.
  return { source: "server", ok: true, id: eng.id, materialized, scoped: "client-withheld" };
}

// ── STAGE 2: MUTATION AUTHORITY ──────────────────────────────────────────────────────────────────
// Stage 1 answered who may SEE. This answers who may CHANGE, and it sits strictly ON TOP: a caller who
// can see a project under Stage 1 still cannot edit its tasks unless they own the project or manage its
// client. Seeing is not editing. Default-deny — every path that cannot positively establish authority
// returns false, including every failure path.
//
// The mutation boundary deliberately distinguishes the exact Administrator identity from a separately
// granted firmWideAccess capability. Ordinary role names and client-supplied labels never qualify.
// This still allows a deliberately configured company-wide operator to act inside their own company;
// the company check below remains ahead of that capability grant. Without that distinction CEO/COO could be locked out of every
// project they do not personally own — while accountCan() goes on short-circuiting true for admin AND
// ceo, so the two authority tables would disagree and the product would behave as though the CEO had
// authority right up to the moment it 403s. That is the ceo/coo regression from Stage 1.1. (The audit
// log's firm-wide feed once mirrored this with a role-key list; it now follows the Settings card, which
// is Administrator-only — see settingsAdministratorOnly.)
const isStage2FirmWide = (account) => isExactAdministrator(account) || accountCan(account, "firmWideAccess");

// 1817 — THE FIRM-WIDE PASS IS COMPANY-SCOPED, AND IT IS DECIDED BEFORE THE WRITE. Three helpers below answered
// isStage2FirmWide with an unconditional yes: callerMayEditTask and callerMayEditEngagement on their first line, and
// rejectUnlessMayEditMilestone after the project check had already said no. So a firm-wide account of one company
// could change another company's task, engagement or milestone that its own read refuses (403) — the company check
// the comment above promises "remains ahead" was behind the short-circuit. The pass now holds only where the READ
// holds: the exact Administrator everywhere, as before; a firm-wide account with a company only on a record that
// the same company-scoped read would show it; a firm-wide account with no company as before (nothing to scope by).
// `readShows` is the read's own predicate for the record, so the write cannot drift from it. Fails closed.
async function firmWidePassesCompanyScope(req, readShows) {
  if (isExactAdministrator(req.account)) return true;
  if (!isStage2FirmWide(req.account)) return false;
  if (!(Number(req.account?.companyId) > 0)) return true;
  try { return Boolean(await readShows()); } catch (_) { return false; }
}

const AUTHORITY_ERROR = "You can only change work on projects you own or manage for your client.";

// SEPARATION OF DUTIES IS SERVER-SIDE AND HAS NO ROLE EXEMPTION — deliberately, and this is the second
// attempt at it.
//
// The re-audit found an admin/ceo ASSIGNEE on a project they do not own being dead-ended: the server
// refused /complete while the browser's `canApproveTask` short-circuited admin/ceo on its first line, so
// the UI offered a button the server would always refuse and never offered submit-for-approval instead.
// The first fix exempted admin/ceo here — which removed the dead end by DELETING the control, and broke
// the very self-approval property T1.6-b established and an audit had already confirmed.
//
// The right repair is the other direction: the server keeps the control, and the BROWSER is corrected to
// agree with it (src/App.jsx `canApproveTask` now applies the self-approval test ahead of the admin/ceo
// short-circuit, so those users are routed to submit-for-approval rather than to a 403). A UI that offers
// an action the server refuses is a UI bug; it is not a reason to weaken the server.

// The caller's authority footprint: the projects they OWN, and the clients those projects belong to.
//
// INTERIM — the same interim Stage 1 flagged at managerProjectIds, and the reason is unchanged. The
// model distinguishes the OWNER of a project from the MANAGER over that project's client, but both
// resolve to project.project.user_id: res.partner.user_id is unpopulated (0 of 7 partners) and
// normalizeClientContact discards the id anyway, so there is no client→manager link to read. Stated
// rather than hidden:
//   • owner and manager COLLAPSE wherever they are the same person, and the disjunction in
//     callerMayEditProject has ONE subject — a caller qualifies by OWNING something, never by being
//     named a client's manager;
//   • "manager over the client" is therefore approximated as "owns at least one project for that
//     client". That is why `clients` is derived from OWNED projects and NOT from visibleClients:
//     visibility includes projects reached through an assigned TASK, so keying on it would hand any
//     employee authority over every project of any client they touch a single task for. Ownership is
//     the only signal here that is not reachable by being assigned work.
// CHANGE HERE when the CRM client→manager data lands — this is the shape the real link plugs into.
async function callerAuthorityScope(req) {
  if (req.__authorityScope) return req.__authorityScope;
  const empty = { projects: new Set(), clients: new Set(), clientNames: new Set() };
  const uid = await odooUserIdForAccount(req.account);
  if (!Number.isFinite(uid)) { req.__authorityScope = empty; return empty; } // unresolvable identity → no authority
  try {
    const projects = await managerProjectIds(uid); // REUSE: the same ownership query Stage 1 scopes on
    const clients = new Set();
    const clientNames = new Set();
    if (projects.size) {
      const rows = await executeOdoo("project.project", "read", [[...projects]], { fields: ["partner_id"] });
      for (const p of rows) {
        if (!Array.isArray(p.partner_id) || !p.partner_id[0]) continue;
        clients.add(Number(p.partner_id[0]));
        // Full normaliser (containmentKey), matching the SEE path's roster (:3088) and the needle at
        // callerMayEditEngagement (:3324). This built the haystack with the partial trim/lower, so an
        // engagement the client could SEE (containmentKey match) was not EDITABLE (partial miss).
        if (p.partner_id[1]) clientNames.add(containmentKey(p.partner_id[1]));
      }
    }
    req.__authorityScope = { projects, clients, clientNames };
  } catch (err) {
    console.error("callerAuthorityScope failed:", err.message);
    req.__authorityScope = empty; // fail closed on RPC error — never widen on failure
  }
  return req.__authorityScope;
}

async function projectPartnerId(projectId) {
  try {
    const [p] = await executeOdoo("project.project", "read", [[Number(projectId)]], { fields: ["partner_id"] });
    return Array.isArray(p?.partner_id) && p.partner_id[0] ? Number(p.partner_id[0]) : null;
  } catch (_) {
    return null;
  }
}

// THE one authority predicate. Every mutation route goes through this or through the task/engagement
// wrappers below — no route re-implements it, because a second inline copy is exactly how the
// closings/scan gate ended up bypassable by its own wrapper.
async function callerMayEditProject(req, projectId) {
  const pid = Number(projectId);
  if (!Number.isFinite(pid) || !pid) return false;
  try {
    const [project] = await executeOdoo("project.project", "read", [[pid]], { fields: ["user_id", "company_id"] });
    if (!project) return false;
    if (isExactAdministrator(req.account)) return true;
    const projectCompanyId = Array.isArray(project.company_id) ? Number(project.company_id[0]) : null;
    if (Number(req.account?.companyId) && projectCompanyId !== Number(req.account.companyId)) return false;
    if (isStage2FirmWide(req.account)) return true;
    const uid = await odooUserIdForAccount(req.account);
    return Number.isFinite(uid) && Array.isArray(project.user_id) && Number(project.user_id[0]) === uid;
  } catch (_) { return false; }
}

async function callerMayEditTask(req, taskId) {
  if (await firmWidePassesCompanyScope(req, () => callerMaySeeTask(req.account, taskId))) return true; // 1817
  try {
    const [task] = await executeOdoo("project.task", "read", [[Number(taskId)]], { fields: ["project_id"] });
    const pid = Array.isArray(task?.project_id) ? Number(task.project_id[0]) : null;
    if (!pid) return false; // a task with no project has no owner to derive authority from → deny
    return await callerMayEditProject(req, pid);
  } catch (_) {
    return false;
  }
}

// Engagements resolve through their project once materialized, and through their client before that —
// clientName is the same documented compromise visibleClients carries, and for the same reason:
// engagement.clientId is null on every record in this store today.
async function callerMayEditEngagement(req, eng) {
  if (await firmWidePassesCompanyScope(req, () => callerMaySeeEngagement(req, eng))) return true; // 1817
  if (!eng) return false;
  if (eng.projectId && (await callerMayEditProject(req, eng.projectId))) return true;
  const scope = await callerAuthorityScope(req);
  if (eng.clientId && scope.clients.has(Number(eng.clientId))) return true;
  return Boolean(eng.clientName && scope.clientNames.has(containmentKey(eng.clientName)));
}

// Rejecters. Return true when they have ALREADY answered the request.
async function rejectUnlessMayEditProject(req, res, projectId) {
  if (await callerMayEditProject(req, projectId)) return false;
  res.status(403).json({ error: AUTHORITY_ERROR });
  return true;
}
async function rejectUnlessMayEditTask(req, res, taskId) {
  if (await callerMayEditTask(req, taskId)) return false;
  res.status(403).json({ error: AUTHORITY_ERROR });
  return true;
}
// Milestones resolve through their project. They were NOT in the Stage 2 brief's list — the sweep found
// them: close/reopen write project.milestone on a project, gated on createEngagement with no scope, so
// any holder could close or reopen any client's monthly closing. Same class, so same treatment.
async function rejectUnlessMayEditMilestone(req, res, milestoneId) {
  let pid = null;
  try {
    const [ms] = await executeOdoo("project.milestone", "read", [[Number(milestoneId)]], { fields: ["project_id"] });
    pid = Array.isArray(ms?.project_id) ? Number(ms.project_id[0]) : null;
  } catch (_) {
    pid = null;
  }
  if (pid && (await callerMayEditProject(req, pid))) return false;
  // Firm-wide stays firm-wide even if the read failed, but only without a company (1817): a firm-wide account with a
  // company passes only on a milestone whose project its own read shows.
  if (await firmWidePassesCompanyScope(req, async () => Boolean(pid) && scopeAllows(await requestScope(req), pid))) return false;
  res.status(403).json({ error: AUTHORITY_ERROR });
  return true;
}

// Resolve a TASK to its project and test it against the caller's scope. This is what closes the
// read-by-id oracle: /tasks/:id/evidence and /attachments/:id/download accepted an arbitrary id from
// any staff caller, because their gates returned true for everyone who was not a client.
async function callerMaySeeTask(account, taskId) {
  if (!account) return false;
  const scope = await visibleProjectIds(account);
  if (scope === "ALL") return true;
  try {
    const [task] = await executeOdoo("project.task", "read", [[Number(taskId)]], { fields: ["project_id"] });
    const pid = Array.isArray(task?.project_id) ? Number(task.project_id[0]) : null;
    return pid !== null && scope.has(pid);
  } catch (_) {
    return false; // fail closed
  }
}

const UNASSIGNED_ACTOR_ERROR = "You can only update tasks assigned to you.";
const CLIENT_TASK_WRITE_ERROR = "You can only submit to your own open document requests.";

// Returns null when the caller may write the task, otherwise the message explaining WHY NOT.
//
// STAGE 2: takes `req` rather than a bare account, because authority needs the per-request memo. The
// four routes behind this helper (complete, submit-completion, message, attachment) all had `req`.
async function actorTaskWriteDenial(taskId, req) {
  const account = req?.account;
  if (!account) return UNASSIGNED_ACTOR_ERROR; // fail closed for unknown callers
  // T1.6-b — a CLIENT may WRITE a task under EXACTLY the condition they may READ it. callerMayAccessTask
  // encodes ownership (by project), the collection PHASE and the collection CATEGORY, so the write gate IS
  // the read gate: the two cannot drift, and a client can only ever submit against a document request they
  // can actually see. Everything below this point is a STAFF authority concept (project ownership,
  // assignment, capabilities) that never applies to a client, so a client returns here either way.
  if (account.roleKey === "client") {
    return (await callerMayAccessTask(account, taskId)) ? null : CLIENT_TASK_WRITE_ERROR;
  }
  // Manager authority is DERIVED FROM THE SESSION. This used to read an `actorIsManager` flag passed
  // straight from req.body — so any request carrying {actorIsManager:true} bought manager authority
  // on a task it would otherwise be refused. The parameter is gone entirely rather than ignored, so
  // the body value cannot be reintroduced by a future edit at a call site.
  //
  // Stage 2 gave this project authority, which was right — but it was written as an early RETURN, and
  // that made the assignee branch below UNREACHABLE for anyone holding assignEmployees. So a MANAGER
  // assigned to a task on a project they did not own was denied, while a plain EMPLOYEE assigned to the
  // SAME task was allowed: more capability, less access. It failed closed, so a correctness bug rather
  // than a security one — but Stage 3's approval model builds on this helper and would have inherited
  // it. The two paths are now evaluated INDEPENDENTLY: project authority is one way in, being assigned
  // the work is another, and holding a capability can no longer take the second one away.
  const hasCapability = accountCan(account, "assignEmployees");
  if (hasCapability && (await callerMayEditTask(req, taskId))) return null;
  // WHO the actor is is session-derived for the same reason: the assignee test used to compare the task
  // against an actorId read from the body, so a caller not on the task could pass a colleague's uid
  // (visible in any task's assignee list) and be granted the write.
  const uid = await odooUserIdForAccount(account);
  if (Number.isFinite(uid)) {
    try {
      const [task] = await executeOdoo("project.task", "read", [[Number(taskId)]], { fields: ["user_ids"] });
      if ((task?.user_ids || []).map(Number).includes(uid)) return null;
    } catch (_) {
      return UNASSIGNED_ACTOR_ERROR; // fail closed on read errors (was: allow)
    }
  }
  // Report the reason that actually applies. A capability holder refused here was being told "you can
  // only update tasks assigned to you" — which is not why they were refused, and points them at the
  // wrong fix. They were refused because the task sits on a project they neither own nor manage.
  return hasCapability ? AUTHORITY_ERROR : UNASSIGNED_ACTOR_ERROR;
}

// The single rejecter for this class — one place deciding both the status and the message. All four
// task-write routes go through it. The old boolean helper (actorCanWriteTask) and the fixed-message
// rejecter (rejectUnassignedActor) are DELETED rather than left behind: with every call site converted
// they had no callers, and a helper kept "just in case" is how a second, drifting copy of an authority
// check gets reintroduced. actorTaskWriteDenial above is the one implementation.
async function rejectUnlessActorMayWriteTask(req, res, taskId) {
  const denial = await actorTaskWriteDenial(taskId, req);
  if (denial === null) return false;
  res.status(403).json({ error: denial });
  return true;
}

// Build message_post kwargs, attributing authorship to the acting user when provided.
async function postKwargs(base, actorId, authorPartnerId) {
  // The chatter neutraliser used to live here. It now lives in executeOdoo(), keyed on the FIELD rather
  // than on this helper, because two routes wrote a permanent chatter body without coming through here
  // (AUD-R4-B-1). Removing it from this path also keeps the transform single-pass — though it is
  // idempotent now, so a double application would no longer corrupt anything either.
  const kwargs = { ...base, message_type: "comment", subtype_xmlid: "mail.mt_comment" };
  const explicit = Number(authorPartnerId) > 0 ? Number(authorPartnerId) : null; // portal: attribute to the client's partner
  const pid = explicit || await partnerIdForUser(actorId);
  if (pid) kwargs.author_id = pid;
  return kwargs;
}
// The client (res.partner) behind a task — so portal messages/uploads are attributed to the client, not the API account.
// WHICH CLIENT OWNS THIS TASK — decided by the PROJECT's partner, and only that. Returns null when it
// cannot be established; every caller must treat null as "unknown", never as a permissive default.
//
// This used to prefer the TASK's own partner_id and fall back to the project. That is the exact field
// callerMayAccessTask refuses to trust (T1.6-a2): it is settable, and where the two disagree it hands the
// task to the wrong tenant in both directions. Two gates disagreeing about what "yours" means is how
// every hole in this workstream began, and F2 made this one an AUTHORITY input — the upload marker it
// produces decides who may delete a document — so it now answers the same way the read gate does.
// (Closes UID 1256, which logged the same drift on the authorship path.)
async function taskClientPartnerId(taskId) {
  try {
    const [task] = await executeOdoo("project.task", "read", [[Number(taskId)]], { fields: ["project_id"] });
    if (Array.isArray(task?.project_id) && task.project_id[0]) {
      const [proj] = await executeOdoo("project.project", "read", [[task.project_id[0]]], { fields: ["partner_id"] });
      if (Array.isArray(proj?.partner_id) && proj.partner_id[0]) return proj.partner_id[0];
    }
  } catch (_) {}
  return null;
}

// AUD-T1-02 (R-2) — the attachment ids carried by messages on this task that a CLIENT may not see.
//
// c340d34 withheld the internal note's TEXT but not the file the note was about, so the client still
// received its id, name, mimetype, size, date and — via the download route — its BYTES. The
// authorization granularity was the TASK; the withholding granularity is the MESSAGE. This computes the
// second one so both gates can apply it.
//
// FAILS CLOSED on an unresolvable subtype: if we cannot tell a private note from a conversation, no
// message counts as public, so every message-linked attachment is withheld — the same rule
// fetchOdooMessages applies to the thread itself.
//
// Note what this deliberately does NOT withhold: an attachment with no message link at all. The client's
// own upload is exactly that (the attachment route links it by res_model/res_id and posts a note WITHOUT
// re-linking attachment_ids), so keying on "referenced by a withheld message" cannot hide the client's
// own documents — which an "only what public messages reference" allowlist would have done.
async function withheldAttachmentIdsForTask(taskId) {
  const commentSubtype = await publicCommentSubtypeId();
  const msgs = await searchReadOdoo("mail.message",
    [["res_id", "=", Number(taskId)], ["model", "=", "project.task"]],
    ["id", "message_type", "subtype_id", "attachment_ids"], { limit: 500, order: "id desc" });
  const withheld = new Set();
  for (const m of msgs) {
    const isPublic = commentSubtype !== null
      && String(m.message_type || "") === "comment"
      && Array.isArray(m.subtype_id) && Number(m.subtype_id[0]) === commentSubtype;
    if (!isPublic) for (const id of (m.attachment_ids || [])) withheld.add(Number(id));
  }
  return withheld;
}

// R-11 R-2 — the POSITIVE set: attachment ids on this task that are established as shared with the
// client. Membership is by evidence, not by absence of evidence.
//
// FAIL-CLOSED IS THE POINT, and it is why this is a separate function rather than an inverted denylist.
// If `mail.mt_comment` cannot be resolved the message limb yields nothing, so the listing narrows to the
// client's own uploads. Under the old denylist the same failure withheld the whole thread INCLUDING the
// public message's attachment, leaving the message-less staff upload as the only survivor — degradation
// concentrated the exposure on the unprotected class. Here degradation removes rows.
async function sharedAttachmentIdsForTask(taskId) {
  const shared = new Set();
  // LIMB 1 — the client's own upload, identified by the marker stamped at creation. Matched on the
  // marker PREFIX rather than a specific partner id: this listing is already scoped to one client by
  // the caller, and the delete gate is what checks the id matches.
  const own = await searchReadOdoo("ir.attachment",
    [["res_model", "=", "project.task"], ["res_id", "=", Number(taskId)], ["description", "like", "[[KZUP|client:"]],
    ["id"], { limit: 200 });
  for (const a of own) shared.add(Number(a.id));
  // LIMB 2 — a staff member deliberately shared it. Recorded on the attachment because Odoo will not
  // re-link an existing attachment to a message.
  const staffShared = await searchReadOdoo("ir.attachment",
    [["res_model", "=", "project.task"], ["res_id", "=", Number(taskId)], ["description", "like", STAFF_SHARE_PREFIX]],
    ["id"], { limit: 200 });
  for (const a of staffShared) shared.add(Number(a.id));
  // LIMB 3 — carried by a PUBLIC message. Unresolvable subtype ⇒ this limb contributes nothing.
  const commentSubtype = await publicCommentSubtypeId();
  if (commentSubtype !== null) {
    const msgs = await searchReadOdoo("mail.message",
      [["res_id", "=", Number(taskId)], ["model", "=", "project.task"],
       ["message_type", "=", "comment"], ["subtype_id", "=", commentSubtype]],
      ["id", "attachment_ids"], { limit: 500, order: "id desc" });
    for (const m of msgs) for (const id of (m.attachment_ids || [])) shared.add(Number(id));
  }
  return shared;
}

// F2 — who uploaded a document, RECORDED rather than inferred. Every Odoo write in this app goes through
// one shared API account, so `create_uid` is the same for a client's upload and the firm's; and "carried
// by no message" also matches a staff file attached without a note. So a client upload is stamped at
// creation with its client-company partner id, and that stamp is what the delete gate reads.
const clientUploadMarker = (partnerId) => (Number(partnerId) > 0 ? `[[KZUP|client:${Number(partnerId)}]]` : "");

// R-11 R-2 — THE DELIBERATE SHARE. An allowlist is only usable if staff have a way to put a file on it.
//
// Today the private path exists only inside Odoo's chatter, and the two Odoo actions that decide
// visibility — attach to a note, attach to a comment — look identical to the person performing them.
// That is not a control anyone can operate correctly, which is part of why the denylist drifted.
//
// A marker rather than a message link, because Odoo rejects re-linking an existing attachment to a
// message (the upload route documents this). So sharing is recorded on the attachment itself, which is
// also where the client-upload marker lives — one place to read, one place to audit.
const STAFF_SHARE_PREFIX = "[[KZSHARE|";
const staffShareMarker = (accountId) => `${STAFF_SHARE_PREFIX}by:${Number(accountId) || 0}|at:${new Date().toISOString()}]]`;

async function fetchTaskAttachments(taskId, { publicOnly = false } = {}) {
  const domain = [["res_model", "=", "project.task"], ["res_id", "=", Number(taskId)]];
  if (publicOnly) {
    // R-11 R-2 (UID 1276 / AUD-T1-09) — AN ALLOWLIST. This was a denylist built from
    // `mail.message.attachment_ids`, and an attachment with NO parent message could never be a member
    // of that set. The application's own upload route deliberately does not link its attachment to a
    // message — there is a comment saying so, because the attachment is already tied to the task by
    // res_model/res_id and Odoo rejects re-linking — so every document uploaded through the ERP, staff
    // or client, sat permanently outside the withheld set and was listed to the client.
    //
    // A denylist answers "what do we know to hide"; the question a client listing must answer is "what
    // do we know is shared". Those differ by exactly the class nobody enumerated.
    //
    // TWO LIMBS, both positive:
    //   · the client's own upload marker, stamped at creation — their own file is theirs to see;
    //   · linked to a PUBLIC message — the deliberate act of sharing, performed in chatter or by the
    //     staff share action.
    // Anything else, including a file predating the marker, is not listed. Nothing is lost: no
    // production deployment exists and no client has ever seen one.
    const sharedIds = await sharedAttachmentIdsForTask(taskId);
    // The predicate goes in the DOMAIN, before `limit: 100`, so the bound applies to the set the client
    // may actually see. Filtering after the limit is the silent-omission failure 11b8b22 fixed for
    // messages: a client's own upload could be pushed off the list by internal attachments and the card
    // would render as though they had uploaded nothing.
    //
    // An EMPTY allowlist must yield an empty listing, so the impossible predicate is explicit. Skipping
    // the push when the set is empty — which is what the denylist did — would list everything, and that
    // is precisely the fail-open this ticket removes.
    domain.push(sharedIds.size ? ["id", "in", [...sharedIds]] : ["id", "in", []]);
  }
  const attachments = await searchReadOdoo("ir.attachment", domain, ["id", "name", "mimetype", "file_size", "create_date"], {
    limit: 100,
    order: "create_date desc"
  });
  return attachments.map((a) => ({
    id: a.id,
    name: a.name || `Attachment ${a.id}`,
    mimetype: a.mimetype || "",
    size: a.file_size || 0,
    date: a.create_date || "",
    url: `/integrations/odoo/attachments/${a.id}/download`
  }));
}

// STAGE 1: takes the caller's visible-project scope ("ALL" or a Set of ids). Aggregates are their own
// leak class — a collapsed number cannot be un-leaked in the browser, and this endpoint additionally
// sits OUTSIDE /integrations (it is reachable via PROTECTED_PREFIXES), so it bypassed every guard that
// only ever watched /integrations. Every query below is now bounded by the scope.
async function fetchOdooDashboardKpis(scope = "ALL") {
  const todayIso = new Date().toISOString().slice(0, 10);
  const scoped = scope !== "ALL";
  const ids = scoped ? [...scope] : [];
  if (scoped && ids.length === 0) {
    // No visible projects ⇒ every count is zero. Returning zeros rather than firm-wide numbers is the
    // whole point; an unresolvable or unassigned caller must not learn the firm's totals.
    return [
      { label: "Active Clients", value: 0, trend: "Your clients" },
      { label: "Odoo Projects", value: 0, trend: "Your projects" },
      { label: "Completed Tasks", value: 0, trend: "Done Odoo tasks" },
      { label: "Pending Tasks", value: 0, trend: "Open Odoo tasks" },
      { label: "Overdue Tasks", value: 0, trend: "On track" },
      { label: "Unassigned Tasks", value: 0, trend: "All assigned" }
    ];
  }
  const [customerCount, projects, tasks] = await Promise.all([
    // "Active Clients" = real Odoo customers (customer_rank). Populates as invoicing/QuickBooks flags customers.
    // Skipped entirely when scoped: it is a firm-wide count by definition, so a scoped caller derives
    // their client total from the projects they can actually see instead.
    scoped ? Promise.resolve(0) : executeOdoo("res.partner", "search_count", [[["customer_rank", ">", 0], ["active", "=", true]]]),
    searchReadOdoo("project.project", scoped ? [["id", "in", ids]] : [], ["id", "name", "task_count"], { limit: 1000 }),
    // Only count tasks that belong to a project (matches Projects/Insights/Progress — excludes private/no-project tasks).
    searchReadOdoo("project.task", scoped ? [["project_id", "in", ids]] : [["project_id", "!=", false]], ["id", "stage_id", "state", "date_deadline", "user_ids"], { limit: 2000 })
  ]);

  // Fallback when no partner is flagged a customer yet: distinct clients that have an active project
  // (project names are "<Client> - <Service>"), matching what every other screen calls a client.
  const distinctProjectClients = new Set(projects.map((p) => String(p.name || "").split(" - ")[0].trim()).filter(Boolean)).size;
  const activeClients = customerCount > 0 ? customerCount : distinctProjectClients;

  // A task is done by Odoo state (1_done/1_canceled) OR by a done-ish stage name — matches the client's isActiveOdooTask.
  // Ticket 1850: the shared helper, so the overdue scan and the automation recipes count exactly what this tile counts.
  const taskIsDone = odooTaskIsDone;
  const completedTasks = tasks.filter(taskIsDone).length;
  const openTasks = tasks.filter((task) => !taskIsDone(task)).length;
  const overdueTasks = tasks.filter((task) => task.date_deadline && task.date_deadline < todayIso && !taskIsDone(task)).length;
  // Unassigned = active project tasks with no assignee (real, actionable — replaces the always-0 "issue/backlog" heuristic).
  const unassignedTasks = tasks.filter((task) => !taskIsDone(task) && (!Array.isArray(task.user_ids) || task.user_ids.length === 0)).length;

  return [
    { label: "Active Clients", value: activeClients, trend: customerCount > 0 ? "Odoo customers" : "Active project clients" },
    { label: "Odoo Projects", value: projects.length, trend: "project.project" },
    { label: "Completed Tasks", value: completedTasks, trend: "Done Odoo tasks" },
    { label: "Pending Tasks", value: openTasks, trend: "Open Odoo tasks" },
    { label: "Overdue Tasks", value: overdueTasks, trend: overdueTasks ? "Needs follow-up" : "On track" },
    { label: "Unassigned Tasks", value: unassignedTasks, trend: unassignedTasks ? "Need an owner" : "All assigned" }
  ];
}

function normalizeGraphEmail(message) {
  const sender = message.from?.emailAddress?.name || message.sender?.emailAddress?.name || "Unknown sender";
  const senderEmail = message.from?.emailAddress?.address || message.sender?.emailAddress?.address || "";
  const receivedDate = message.receivedDateTime ? new Date(message.receivedDateTime) : null;
  // The one path where the PRODUCER DECLARES the encoding: Microsoft Graph sets body.contentType, so
  // "html" here is a fact rather than a guess about the shape of the value. AUD-R6-F-13: the previous
  // tag-shaped pattern left the doctype and the MSO conditionals that Outlook puts in every message.
  const bodyText = message.body?.contentType === "html"
    ? htmlToPlainText(message.body?.content).replace(/\n+/g, " ").trim()
    : String(message.body?.content || message.bodyPreview || "").trim();

  return {
    id: message.id,
    category: "Follow-ups",
    sender,
    senderEmail,
    email: senderEmail,
    client: sender,
    clientName: sender,
    subject: message.subject || "(No subject)",
    receivedTime: receivedDate
      ? receivedDate.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      : "Unknown time",
    bodyPreview: message.bodyPreview || bodyText.slice(0, 180),
    body: bodyText || message.bodyPreview || "",
    hasAttachments: Boolean(message.hasAttachments),
    linkedProject: "Outlook inbox",
    status: "new",
    source: "Outlook"
  };
}

async function acquireGraphToken(req) {
  if (req.session.accessToken) return req.session.accessToken;

  const account = req.session.account;
  if (!account) return null;

  try {
    const result = await msalClient.acquireTokenSilent({
      account,
      scopes: graphScopes
    });
    req.session.account = result.account;
    req.session.accessToken = result.accessToken;
    return result.accessToken;
  } catch {
    const refreshToken = req.session.refreshToken;
    if (!refreshToken) return null;
    const result = await msalClient.acquireTokenByRefreshToken({
      refreshToken,
      scopes: graphScopes
    });
    req.session.account = result.account;
    req.session.accessToken = result.accessToken;
    req.session.refreshToken = result.refreshToken || refreshToken;
    return result.accessToken;
  }
}

app.get("/dashboard/kpis", async (req, res) => {
  // KPIs come from Odoo when configured; there is no mock fallback (returns []).
  let kpis = [];
  let source = "Mock";

  if (hasOdooConfig()) {
    try {
      kpis = await fetchOdooDashboardKpis(await requestScope(req));
      source = "Odoo";
    } catch (error) {
      console.error("Odoo KPI fetch failed, using mock KPIs:", error.message);
    }
  }

  res.json({ source, kpis });
});

app.get("/auth/login", async (req, res) => {
  if (!hasAzureConfig()) {
    res.status(500).send("Microsoft Graph auth is not configured. Add Azure settings to .env.");
    return;
  }

  const authCodeUrl = await msalClient.getAuthCodeUrl({
    scopes: graphScopes,
    redirectUri: process.env.AZURE_REDIRECT_URI,
    prompt: "select_account"
  });
  req.session.authStartedAt = Date.now();
  res.redirect(authCodeUrl);
});

app.get("/auth/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (!code) {
    res.redirect(`${frontendUrl}?outlook=error`);
    return;
  }

  try {
    const result = await msalClient.acquireTokenByCode({
      code,
      scopes: graphScopes,
      redirectUri: process.env.AZURE_REDIRECT_URI
    });
    req.session.user = result.account;
    req.session.accessToken = result.accessToken;
    req.session.account = result.account;
    req.session.refreshToken = result.refreshToken;
    req.session.save((err) => {
      if (err) {
        // R-12: was `console.error("Session save error:", err)` — the one call site that logged an error
        // OBJECT and let the console formatter walk it. That is the shape that carries `err.config.data`,
        // and it is why the convention needed a backstop rather than a fortieth careful author.
        console.error("Session save error: " + safeErrorMessage(err, "session save failed"));
        res.status(500).send("Session save failed");
        return;
      }
      res.redirect(process.env.FRONTEND_URL || frontendUrl);
    });
  } catch (error) {
    console.error("Outlook auth callback failed:", error.message);
    res.redirect(`${frontendUrl}?outlook=error`);
  }
});

app.get("/auth/logout", (req, res) => {
  // Disconnect Outlook only — keep the dashboard login session intact.
  if (req.session) {
    delete req.session.accessToken;
    delete req.session.refreshToken;
    delete req.session.account;
    delete req.session.user;
  }
  req.session.save(() => res.json({ connected: false }));
});

app.get("/auth/status", (req, res) => {
  if (req.session && req.session.accessToken) {
    res.json({
      connected: true,
      user: req.session.user || req.session.account,
      configured: true
    });
    return;
  }

  res.json({
    connected: false,
    user: req.session.user || null,
    configured: hasAzureConfig()
  });
});

app.get("/emails/live", async (req, res) => {
  if (!req.session.accessToken) {
    res.status(401).json({ error: "Outlook account is not connected." });
    return;
  }

  try {
    const accessToken = await acquireGraphToken(req);
    if (!accessToken) {
      res.status(401).json({ error: "Outlook session expired. Please reconnect." });
      return;
    }

    const graphResponse = await axios.get("https://graph.microsoft.com/v1.0/me/messages", {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: {
        "$top": 20,
        "$select": "id,subject,from,receivedDateTime,bodyPreview,body,hasAttachments"
      }
    });

    res.json({
      source: "Outlook",
      emails: (graphResponse.data.value || []).map(normalizeGraphEmail)
    });
  } catch (error) {
    const status = error.response?.status || 500;
    console.error("Graph email fetch failed:", error.response?.data || error.message);
    res.status(status === 401 ? 401 : 502).json({ error: "Unable to fetch Outlook emails right now." });
  }
});

app.get("/integrations/odoo/status", async (_req, res) => {
  if (!hasOdooConfig()) {
    res.json({ connected: false, configured: false, message: "Odoo environment variables are not configured." });
    return;
  }

  try {
    const auth = await getOdooUid();
    // Report the GATED database and read-only state the WRITE GATE actually enforces, not the connection
    // accessor odooDatabase(), which falls back to odooDefaults.db = "kozmandb" (the only allowlisted
    // database). With ODOO_DB unset the fallback named a writable database and readOnly=false, so the UI
    // offered write controls that every write route then 403'd. gatedOdooDatabase() + ODOO_TEST_DATABASES
    // are the same inputs rejectNonTestServerWrite() uses, and isReadOnlyOdooSession() the same input
    // rejectReadOnlyOdooWrite() uses — so /status reports read-only exactly when a write would be refused.
    const gatedDatabase = gatedOdooDatabase();
    res.json({
      connected: true,
      configured: true,
      url: odooBaseUrl(),
      database: gatedDatabase,
      username: auth.username || process.env.ODOO_USERNAME,
      uid: auth.uid,
      readOnly: isReadOnlyOdooSession() || !ODOO_TEST_DATABASES.has(gatedDatabase)
    });
  } catch (error) {
    console.error("Odoo status check failed:", error.message);
    res.status(502).json({ connected: false, configured: true, message: "Unable to connect to Odoo." });
  }
});

// Client Contacts directory — internal roles only (clients use their own portal).
app.get("/integrations/odoo/client-contacts", async (req, res) => {
  if (req.account?.roleKey === "client") { res.status(403).json({ error: "Not available for client accounts." }); return; }
  try {
    const contacts = await fetchClientContacts();
    if (accountCan(req.account, "viewAllClientContacts")) {
      if (isExactAdministrator(req.account)) {
        res.json({ source: "Odoo", contacts, scoped: "administrator" }); return;
      }
      const companyId = Number(req.account?.companyId);
      const scoped = Number.isSafeInteger(companyId) && companyId > 0
        ? contacts.filter((contact) => Number(contact.companyOwnerId) === companyId)
        : [];
      res.json({ source: "Odoo", contacts: scoped, scoped: "company" }); return;
    }
    // SCOPE DECISION (stated, not defaulted): a scoped role sees the contacts of THEIR clients — the
    // clients of the projects they can see — not the firm's whole directory. The alternative,
    // "all staff see every client contact", would make the directory a client-list oracle: a senior on
    // one engagement could enumerate every client the firm has, which is precisely the visibility the
    // model withholds at the project level. Matched on partner ID, never on name.
    const mine = await visibleClients(req);
    if (mine === "ALL") { res.json({ source: "Odoo", contacts }); return; }
    const visible = contacts.filter((c) => mine.ids.has(Number(c.partnerId)) || mine.ids.has(Number(c.parentId)));
    res.json({ source: "Odoo", contacts: visible, scoped: "staff-visibility" });
  } catch (error) {
    console.error("Client contacts fetch failed:", error.message);
    res.status(502).json({ error: "Unable to fetch client contacts." });
  }
});
// Add a client contact (person under a company) or a client company. Internal roles only.
app.post("/integrations/odoo/client-contacts", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  if (req.account?.roleKey === "client") { res.status(403).json({ error: "Not available for client accounts." }); return; }
  // UID 1606a — capability gate. The two guards above are ENVIRONMENT kill-switches, not authority (they
  // now answer 403 with an ENVIRONMENT_* code precisely so they cannot be mistaken for this line), and the
  // client exclusion admits every staff account including a zero-capability one. R-30 drove this route with
  // a signed-in `auditor` (actions: []) and it answered 200 and created the res.partner.
  //
  // R-14 gated the sibling PUT and left this POST and the DELETE below. Harden the CLASS: all three members
  // of the family now demand the same capability, and the harness asserts the COUNT of gated members rather
  // than the presence of one gate.
  if (!accountCan(req.account, "manageClientContacts")) { res.status(403).json({ error: CLIENT_CONTACTS_ERROR }); return; }
  const name = String(req.body?.name || "").trim();
  if (!name) { res.status(400).json({ error: "A name is required." }); return; }
  try {
    if (req.body?.isCompany) {
      // R-8b R-2: this branch had NO dedup lookup at all — it created a company on every call, so a
      // repeat of the same name minted a second tenancy candidate. Search on the value the write path
      // will actually store, which is the whole invariant: one authority for the key and the value.
      const existing = await findCompanyByStoredName(name);
      if (existing !== null) { res.status(200).json({ source: "Odoo", id: existing, isCompany: true, reused: true }); return; }
      const vals = { name, is_company: true, customer_rank: 1 };
      if (req.body?.email) vals.email = String(req.body.email).trim();
      if (req.body?.phone) vals.phone = String(req.body.phone).trim();
      const id = await executeOdoo("res.partner", "create", [vals]);
      res.status(201).json({ source: "Odoo", id, isCompany: true });
      return;
    }
    // Person contact — attach to a company by id, or find-or-create one by name.
    let parentId = Number.isFinite(Number(req.body?.companyId)) ? Number(req.body.companyId) : null;
    const companyName = String(req.body?.companyName || "").trim();
    if (!parentId && companyName) {
      // R-8b R-2: searched the RAW name while the write path stores denyRecordControls(name) bounded to
      // 512 — so a name carrying a tab (U+0009 ∈ Cc) never matched the row it had itself created, and
      // every repeat minted another company.
      const existing = await findCompanyByStoredName(companyName);
      parentId = existing !== null ? existing : await executeOdoo("res.partner", "create", [{ name: companyName, is_company: true, customer_rank: 1 }]);
    }
    const vals = { name, is_company: false, customer_rank: 1 };
    if (req.body?.email) vals.email = String(req.body.email).trim();
    if (req.body?.phone) vals.phone = String(req.body.phone).trim();
    if (req.body?.jobPosition) vals.function = String(req.body.jobPosition).trim();
    if (parentId) vals.parent_id = parentId;
    const id = await executeOdoo("res.partner", "create", [vals]);
    res.status(201).json({ source: "Odoo", id, parentId: parentId || null });
  } catch (error) {
    console.error("Create client contact failed:", error.message);
    res.status(502).json({ error: "Unable to create the contact." });
  }
});
// Task 4: edit a client contact (res.partner). Internal roles only. (Lead-sourced rows aren't res.partner — the UI hides edit/delete for those.)
app.put("/integrations/odoo/client-contacts/:id", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  if (req.account?.roleKey === "client") { res.status(403).json({ error: "Not available for client accounts." }); return; }
  // R-14 (UID 1329) — capability gate. The role check above is not a capability check: it excludes clients and admits every staff
  // account including a zero-capability employee. Renaming a client contact is a permanent-record write.
  // UID 1606a — MOVED from `assignEmployees` to `manageClientContacts`. A declared WIDENING:
  // `assignEmployees` holders are admin, ceo, coo, manager, while the Contacts screen has always shown
  // Edit/Delete to admin, ceo, coo, cfo, hr_head, operations, manager. So cfo, hr_head and operations have
  // been seeing an Edit button this route refused ever since R-14 picked the nearest fit. The move restores
  // the holder set the product presents; it does not invent one.
  if (R14_DISABLED !== "gate" && !accountCan(req.account, "manageClientContacts")) { res.status(403).json({ error: CLIENT_CONTACTS_ERROR }); return; }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: "A valid contact id is required." }); return; }
  const vals = {};
  if (req.body?.name !== undefined) { const n = String(req.body.name).trim(); if (!n) { res.status(400).json({ error: "A name is required." }); return; } vals.name = n; }
  if (req.body?.email !== undefined) vals.email = String(req.body.email || "").trim();
  if (req.body?.phone !== undefined) vals.phone = String(req.body.phone || "").trim();
  if (req.body?.jobPosition !== undefined) vals.function = String(req.body.jobPosition || "").trim();
  if (!Object.keys(vals).length) { res.status(400).json({ error: "Nothing to update." }); return; }
  try {
    await executeOdoo("res.partner", "write", [[id], vals]);
    appendAudit(req, "contact", `edited client contact #${id}`);
    res.json({ source: "Odoo", ok: true, id });
  } catch (error) {
    console.error("Edit client contact failed:", error.message);
    res.status(502).json({ error: "Unable to edit this contact." });
  }
});
// Task 4: delete a client contact — hard delete, falling back to archive if Odoo blocks it (linked records).
app.delete("/integrations/odoo/client-contacts/:id", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  if (req.account?.roleKey === "client") { res.status(403).json({ error: "Not available for client accounts." }); return; }
  // UID 1606a — capability gate. Ungated before this: any authenticated staff account could unlink or
  // archive any res.partner in the directory. The most destructive member of the family was the one R-14
  // left open, because that remediation was reasoned per-route rather than per-family.
  if (!accountCan(req.account, "manageClientContacts")) { res.status(403).json({ error: CLIENT_CONTACTS_ERROR }); return; }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: "A valid contact id is required." }); return; }
  try {
    try {
      await executeOdoo("res.partner", "unlink", [[id]]);
      appendAudit(req, "contact", `deleted client contact #${id}`);
      res.json({ source: "Odoo", ok: true, id, archived: false });
    } catch (e) {
      await executeOdoo("res.partner", "write", [[id], { active: false }]);
      appendAudit(req, "contact", `archived client contact #${id} (delete blocked by linked records)`);
      res.json({ source: "Odoo", ok: true, id, archived: true });
    }
  } catch (error) {
    console.error("Delete client contact failed:", error.message);
    res.status(502).json({ error: "Unable to delete this contact." });
  }
});

let lastMonthlyRunYmd = null; // day-guard: run the rolling-engagement catch-up at most once per calendar day on data load
app.get("/integrations/odoo/data", async (req, res) => {
  // T1.2b: a client-role caller receives their OWN company's task-progression data, scoped by clientId
  // (the account's Odoo COMPANY id) — the change that lets a real client's portal populate. Scoping is
  // SERVER-SIDE and authoritative; the browser never re-derives it (a client-side relabel is exactly the
  // persona-switcher hole T1 exists to close). Only "task progression + doc collection" sections are
  // FETCHED — financials, CRM, the client roster and staff are never read, so there is nothing to leak:
  // you cannot disclose rows you never loaded. No clientId, or an Odoo failure, yields the empty payload
  // — fail closed, never firm-wide. (Per-client CATEGORY permissions + field trimming are T1.4/T1.5/T1.6.)
  if (req.account?.roleKey === "client") {
    const clientPayload = (extra) => ({
      source: "Odoo",
      contacts: [], invoices: [], projects: [], tasks: [], milestones: [],
      taskStages: [], recurringTasks: [], recurrences: [],
      users: [], companies: [], departments: [], employees: [], errors: [],
      // T1.6-a: the grant the payload was trimmed against, on EVERY branch, so the browser never has to
      // guess whether an empty list means "not granted" or "nothing yet".
      portal: { categories: portalCategoriesFor(req.account), unclassified: 0 },
      ...extra
    });
    const me = callerClientRef(req.account);
    if (!me.id) return res.json(clientPayload({ scoped: "client-withheld", notice: "This account is not yet linked to a client company." }));
    try {
      // The client's partner SET = the company plus every contact under it (commercial_partner_id), so a
      // project owned by a CONTACT of the company still counts as the client's — the same company
      // normalisation callerMayAccessTask uses (partnerCompanyId), resolved in ONE read instead of N.
      const companyPartners = await searchReadOdoo("res.partner", [["commercial_partner_id", "=", me.id]], ["id"], { limit: 2000 });
      const clientPartnerIds = new Set(companyPartners.map((p) => Number(p.id)));
      clientPartnerIds.add(me.id);
      // fetchOdooTaskStages is deliberately NOT called here. It reads project.task.type firm-wide and
      // nothing in the client payload uses the result any more, so the strongest version of withholding
      // it is not to load it: you cannot disclose rows you never read — the same principle this branch
      // already applies to financials, CRM and the client roster.
      const [allProjects, allTasks, allMilestones] = await Promise.all([
        fetchOdooProjects(), fetchOdooTasks(), fetchOdooMilestones()
      ]);
      const projects = allProjects.filter((p) => clientPartnerIds.has(Number(p.partnerId)));
      const mineProjectIds = new Set(projects.map((p) => Number(p.id)));
      const mineTasks = allTasks.filter((t) => mineProjectIds.has(Number(t.projectId)));
      const milestones = allMilestones.filter((m) => mineProjectIds.has(Number(m.projectId)));
      // T1.4b-2: stamp the portal PHASE and a state-derived DONE onto the client's task rows, so the
      // browser stops deciding either from a stage NAME.
      //  · phase — read from the pin. If a stage predates the pinning it is resolved ONCE by name against
      //    the templates' declared keys and then PINNED by id, so this never runs again for that stage.
      //    Unresolved stays unresolved and is shipped as "internal": a stage we cannot classify must
      //    never reach a client (fail closed).
      //  · done — from Odoo `state` ONLY. The browser's isActiveOdooTask also tests the stage NAME with
      //    /done|closed|complete|cancel/i, so a stage merely NAMED like an ending would read as finished
      //    regardless of its state. That belongs nowhere near a client's view of their own progress.
      let unresolvedStages = 0;
      const tasks = mineTasks.map((t) => {
        const sid = Number(t.stageId);
        // Same precedence as taskStagePhaseFrom — the LIVE stage name first, the pin only as a fallback.
        // These two disagreed: /data preferred the pin (whose remembered name can be stale after an Odoo
        // stage rename) while the evidence and write gates preferred the live name, so for one read the
        // payload and the gate could classify the same stage differently. It self-healed on the next
        // read, but two gates disagreeing about the same fact is how every hole in this workstream began.
        let phase = null;
        if (Number.isFinite(sid) && sid > 0) {
          phase = resolveStagePhaseByName(t.stage) || stagePhaseOf(sid);
          if (phase) pinStagePhase(sid, phase, "name", t.stage, t.projectId);
        }
        if (!phase) unresolvedStages++;
        // T1.6-b — a task the client has already submitted (evidence uploaded, "complete" pressed) carries
        // a pending client-sourced approval and is NOT yet done. Marking it lets the portal show "awaiting
        // confirmation" instead of leaving it under "action needed", where the client would re-upload
        // thinking the first attempt failed. Only source:"client" entries count — a staff submission is
        // the firm's own bookkeeping, not something the client is waiting on.
        const awaitingConfirmation = taskApprovals.some((a) => Number(a.taskId) === Number(t.id) && a.source === "client");
        // Trimmed AFTER stamping, so `phase` / `done` / `awaitingConfirmation` survive the allowlist rather
        // than being computed and then dropped.
        return clientTaskRow({ ...t, phase: phase || "internal", done: ["1_done", "1_canceled"].includes(String(t.state || "")), awaitingConfirmation });
      });
      // Loud, not silent. An unresolved stage renders as an EMPTY documents card, which is
      // indistinguishable from "nothing is being asked of you" — the failure mode this workstream keeps
      // fighting. Say so, and say how to fix it.
      if (unresolvedStages) {
        console.warn(`[portal] ${unresolvedStages} task(s) sit in an UNRESOLVED stage for client ${me.id} and are treated as internal (hidden). Declare that stage's phase on its service template (Settings → Services).`);
      }
      // T1.6-a — the CATEGORY trim. It runs STRICTLY AFTER the tenant filter above, over rows that are
      // already known to belong to this client. That ORDER is the security property: a category is a
      // permission to see LESS of your own data, never a permission to see more. Applied the other way
      // round — trimming a firm-wide set by category and filtering by tenant afterwards — a `progress`
      // grant would pull in every client's timeline. Nothing below re-reads Odoo; it only removes.
      const cats = portalCategoriesFor(req.account);
      const seeCollection = cats.includes("collection");
      const seeProgress = cats.includes("progress");
      // A collection-phase task is the firm ASKING the client for something; anything else is the firm's
      // own work, which the client sees only as timeline progress.
      const shownTasks = tasks.filter((t) => (t.phase === "collection" ? seeCollection : seeProgress));
      // Milestones ARE the progress timeline, so they go with the grant.
      //
      // PROJECTS: audit fix (T1.6-a issue 1). The first cut kept the full normalizer row on the reasoning
      // that a project carries no progress of its own — `progress` is computed in the browser from the
      // task rows, which are already trimmed. That reasoning was incomplete, and the comment asserting it
      // was worse than the code: the row also carries `description` (free-text internal notes), `user` /
      // `userId` / `managerId` (which of the firm's staff is on the engagement) and `taskCount` — and
      // taskCount comes STRAIGHT FROM ODOO and counts the tasks just withheld, so it is a work-volume
      // oracle for exactly the rows a collection-only client is not allowed to see.
      //
      // So client project rows are now built from an ALLOWLIST. A denylist would leak the next field
      // somebody adds to normalizeOdooProject; an allowlist fails closed by construction. The fields kept
      // are the ones the portal actually consumes — verified against PortalView and projectsWithTasks,
      // neither of which reads description, taskCount, user, userId or managerId.
      //
      // And with NEITHER category granted the rows go entirely: PortalView withholds both cards in that
      // case, so nothing consumes them and they would be pure disclosure.
      const shownProjects = seeCollection || seeProgress ? projects.map(clientProjectRow) : [];
      return res.json(clientPayload({
        scoped: "client",
        projects: shownProjects,
        tasks: shownTasks,
        milestones: seeProgress ? milestones.map(clientMilestoneRow) : [],
        // taskStages is withheld from clients entirely — the fourth array, and the only one in this
        // payload that was never tenant-scoped: fetchOdooTaskStages reads project.task.type FIRM-WIDE
        // (every project's stages, limit 100), so each client received the firm's whole workflow
        // vocabulary. Nothing client-side consumes it: the portal timeline derives its stages from the
        // task rows' own `stage`, and odooData.taskStages feeds only staff kanban pickers, which fall
        // back to a static list when it is empty.
        taskStages: [],
        // Counted BEFORE the trim, and reported rather than swallowed: the portal says "N items could not
        // be classified" instead of quietly dropping them, because an empty card and a withheld card look
        // identical to the person who needs to act on it.
        portal: { categories: cats, unclassified: unresolvedStages },
      }));
    } catch (error) {
      console.error("Client /data scope failed:", error.message);
      return res.json(clientPayload({ scoped: "client-error", errors: [{ section: "data", code: "load_failed", message: "Unable to load your portal data right now." }] }));
    }
  }
  // Rolling monthly engagements: when automatic processing is explicitly enabled, the first dashboard load
  // of each day ensures every active retainer's due months have their task lists generated. Fire-and-forget +
  // once/day keeps it off the /data response path; the shared automatic gate below remains authoritative.
  // IN THE SCAN/MATERIALIZATION CLASS, DELIBERATELY NOT GATED — stated so it is a decision, not an
  // oversight. This is the one remaining caller of the mint machinery reachable without
  // createEngagement, so it belongs in the sweep even though it stays open. Three properties make it
  // materially different from POST /notifications/scan-overdue, which was gated:
  //   • it runs at most ONCE PER DAY per process (the lastMonthlyRunYmd latch below), so it cannot be
  //     replayed at will the way a manual trigger can;
  //   • the caller chooses NOTHING — no ids, no values, no owner; it materializes exactly the
  //     already-approved engagements that the 9 AM tick would have;
  //   • gating it on createEngagement would mean a new month's task lists only appear when a manager
  //     happens to open the dashboard, which is a correctness regression, not a hardening.
  // If the trigger ever becomes replayable or caller-parameterised, it must move behind
  // rejectScanTrigger with the rest of the class. Note the latch is PER-PROCESS: a clustered or
  // multi-worker deployment gets one run per worker per day. That is a volume concern, not a
  // correctness or authorization one — materialization is idempotent via generatedPeriods — but it is
  // the third condition to weigh if this ever moves off a single node.
  try {
    const todayYmd = new Date().toISOString().slice(0, 10);
    if (lastMonthlyRunYmd !== todayYmd) {
      lastMonthlyRunYmd = todayYmd;
      runAutomaticMonthlyEngagements("lazy dashboard trigger").catch((e) => console.error("Lazy monthly engagements run failed:", e.message));
    }
  } catch (e) { console.error("Lazy monthly trigger failed:", e.message); }
  const sections = {
    contacts: fetchOdooContacts,
    invoices: fetchOdooInvoices,
    projects: fetchOdooProjects,
    tasks: fetchOdooTasks,
    milestones: fetchOdooMilestones,
    taskStages: fetchOdooTaskStages,
    recurringTasks: fetchOdooRecurringTasks,
    recurrences: fetchOdooRecurrences,
    users: fetchOdooUsers,
    companies: fetchOdooCompanies,
    departments: fetchOdooDepartments,
    employees: fetchOdooEmployees
  };
  const payload = {
    source: "Odoo",
    contacts: [],
    invoices: [],
    projects: [],
    tasks: [],
    milestones: [],
    taskStages: [],
    recurringTasks: [],
    recurrences: [],
    users: [],
    companies: [],
    departments: [],
    employees: [],
    errors: []
  };

  // PERF: this loop used to be strictly sequential — each section awaited in turn, each followed by a
  // fixed `await wait(180)`. That sleep alone cost 16 x 180ms = 2,880 ms, ~45% of a measured 6,343 ms
  // median for a 142 kB payload; the remainder was 16 serial Odoo round-trips. The cost is
  // round-trip-bound, not data-bound, so it does NOT shrink as record counts shrink.
  //
  // DEPENDENCY MAP (verified before parallelising, not assumed): all 12 loaders are independent — each
  // takes no arguments, so none consumes another's output. (Round 7 removed the four old-CRM sections,
  // among them the one loader that re-fetched another section's model itself.)
  //
  // Bounded concurrency rather than all 12 at once: the blanket sleep was a pessimistic guard against
  // Odoo throttling, and a 12-wide burst could trip the limiter that sleep was hiding. A small pool
  // keeps nearly all of the win while staying gentle, and a genuine 429 still backs off through
  // withOdooRateLimitRetry — the correct mechanism — instead of every request paying 180ms blindly.
  // If throttling ever appears, lower this number; do not reinstate a blanket sleep.
  const SECTION_CONCURRENCY = 6;
  const sectionEntries = Object.entries(sections);
  for (let i = 0; i < sectionEntries.length; i += SECTION_CONCURRENCY) {
    await Promise.all(sectionEntries.slice(i, i + SECTION_CONCURRENCY).map(async ([key, loadSection]) => {
      try {
        payload[key] = await loadSection();
      } catch (error) {
        console.error(`Odoo ${key} fetch failed:`, error.message);
        const accessDenied = isOdooAccessDenied(error);
        payload.errors.push({
          section: key,
          code: accessDenied ? "access_denied" : error.response?.status === 429 ? "rate_limited" : "load_failed",
          optional: accessDenied,
          message: accessDenied
            ? "The configured Odoo API user does not have permission to read this model."
            : error.response?.status === 429 ? "Odoo rate limit reached." : "Unable to load this section."
        });
      }
    }));
  }

  // Mixed dashboard payloads are narrowed by the same page capabilities that gate their dedicated
  // endpoints. A disabled page therefore cannot be recovered by calling /data directly.
  if (!accountCan(req.account, "viewProjects")) {
    payload.projects = []; payload.tasks = []; payload.milestones = []; payload.recurringTasks = []; payload.recurrences = [];
  }
  if (!accountCan(req.account, "viewClientContacts")) payload.contacts = [];
  if (!accountCan(req.account, "viewOrganization")) {
    payload.departments = []; payload.employees = []; payload.users = [];
  }

  // Company membership is the first staff boundary. A project/client predicate never widens this set.
  const accountCompanyId = Number(req.account?.companyId);
  if (!isExactAdministrator(req.account) && Number.isSafeInteger(accountCompanyId) && accountCompanyId > 0) {
    payload.companies = (payload.companies || []).filter((row) => Number(row.id) === accountCompanyId);
    payload.departments = (payload.departments || []).filter((row) => Number(row.companyId) === accountCompanyId);
    payload.employees = (payload.employees || []).filter((row) => Number(row.companyId) === accountCompanyId);
    payload.users = (payload.users || []).filter((row) => Number(row.companyId) === accountCompanyId || (row.companyIds || []).map(Number).includes(accountCompanyId));
    payload.projects = (payload.projects || []).filter((row) => Number(row.companyId) === accountCompanyId);
    const companyProjectIds = new Set(payload.projects.map((row) => Number(row.id)));
    payload.tasks = (payload.tasks || []).filter((row) => companyProjectIds.has(Number(row.projectId)));
    payload.milestones = (payload.milestones || []).filter((row) => companyProjectIds.has(Number(row.projectId)));
    payload.recurringTasks = (payload.recurringTasks || []).filter((row) => companyProjectIds.has(Number(row.projectId)));
  }

  // ── STAGE 1: intersect the payload with the caller's visible projects ───────────────────────────
  // This is the seam the entire bug ran through. Every loader above is firm-wide by construction —
  // they take no caller argument and pass empty Odoo domains — so the narrowing happens here, on the
  // way out. Filtering the RESPONSE rather than the queries leaves the loaders and their concurrency
  // pool untouched while still ensuring the rows never reach a caller who may not see them, which is
  // the property that matters. (Pushing the scope down into the Odoo domains is the efficiency win,
  // and a later refinement — it changes performance, not the boundary.)
  const scope = await requestScope(req);
  if (scope !== "ALL") {
    const projectIdOf = (row) => (row?.projectId ?? (Array.isArray(row?.project_id) ? row.project_id[0] : null));
    const visible = (pid) => scopeAllows(scope, pid);
    payload.projects = (payload.projects || []).filter((p) => visible(p?.id));
    payload.tasks = (payload.tasks || []).filter((t) => visible(projectIdOf(t)));
    payload.milestones = (payload.milestones || []).filter((m) => visible(projectIdOf(m)));
    payload.recurringTasks = (payload.recurringTasks || []).filter((t) => visible(projectIdOf(t)));
    // Recurrences carry no project of their own — they are referenced BY tasks — so they follow the
    // tasks that survived rather than being filtered independently.
    const liveRecurrenceIds = new Set(
      [...payload.tasks, ...payload.recurringTasks].map((t) => t?.recurrenceId).filter((x) => x !== null && x !== undefined).map(Number)
    );
    payload.recurrences = (payload.recurrences || []).filter((r) => liveRecurrenceIds.has(Number(r?.id)));

    // ── STAGE 1.1: the CLIENT axis ────────────────────────────────────────────────────────────────
    // Stage 1 scoped the project rows and left these sections firm-wide, disclosed in a comment. That
    // disclosure was accurate and still wrong: /client-contacts was scoped so a senior could not
    // enumerate the firm's clients, while THIS endpoint re-served the same res.partner directory on
    // the next line down. Scoping one instance of a capability and leaving its siblings open is not a
    // partial fix, it is no fix — the oracle answers the same question either way.
    const clients = await visibleClients(req);
    const clientIds = clients === "ALL" ? null : clients.ids;
    const clientNames = clients === "ALL" ? null : clients.names;
    const named = (v) => clientNames.has(containmentKey(v)); // one normaliser on both sides (AUD-R6-F-12)

    // contacts = res.partner where is_company — THE roster. Matched by partner ID, which is exact.
    payload.contacts = (payload.contacts || []).filter((c) => clientIds.has(Number(c?.id)));
    // invoices are matched on the client NAME set — exact + case-folded, never substring ("Med" must not
    // match "HelioMed Clinics", the hazard T1 removed from the portal). The opportunity and lead-chatter rows
    // that shared this filter went with the old CRM in round 7.
    payload.invoices = (payload.invoices || []).filter((i) => named(i?.partner));
    // users is MOSTLY firm staff (fine to ship), but portal users are created by /portal/prepare with
    // `name: clientName` — so a share===true row IS a client company name plus that contact's login
    // email. Drop the portal rows outside the caller's clients; internal staff rows are untouched.
    payload.users = (payload.users || []).filter((u) => !u?.share || named(u?.name));
    payload.scoped = "staff-visibility";
    // STILL firm-wide, and correctly so: companies / departments / employees. `companies` is
    // res.company — the FIRM's own legal entities behind the company switcher, NOT clients (proven by
    // fetchClientContacts, which reads res.company precisely to EXCLUDE those ids from the client
    // directory). Scoping it would blank the switcher and leave currentCompany unresolved while
    // closing nothing. departments/employees are the firm's own org chart and staff — a separate
    // HR-privacy question, not the client-roster class.
  }

  res.status(payload.errors.length === Object.keys(sections).length ? 502 : 200).json(payload);
});

// Update which companies a user can access (res.users.company_ids) — used by the Org & Teams company-access editor.
app.put("/integrations/odoo/users/:id/companies", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  // R-14 (UID 1279) — capability gate. Company access IS the tenancy boundary, so this is a privilege write.
  if (R14_DISABLED !== "gate" && !accountCan(req.account, "manageMembers")) { res.status(403).json({ error: "You do not have permission to change which companies a user can see." }); return; }
  const id = Number(req.params.id);
  const companyIds = Array.isArray(req.body?.companyIds) ? [...new Set(req.body.companyIds.map(Number).filter(Number.isFinite))] : [];
  if (!Number.isFinite(id) || id <= 0 || !companyIds.length) { res.status(400).json({ error: "A user id and at least one company are required." }); return; }
  try {
    const [u] = await executeOdoo("res.users", "read", [[id]], { fields: ["company_id", "name"] });
    const curDefault = Array.isArray(u?.company_id) ? u.company_id[0] : null;
    const newDefault = companyIds.includes(curDefault) ? curDefault : companyIds[0];
    await executeOdoo("res.users", "write", [[id], { company_ids: [[6, 0, companyIds]], company_id: newDefault }]);
    appendAudit(req, "role", `set company access for ${u?.name || `user #${id}`} → ${companyIds.length} compan${companyIds.length === 1 ? "y" : "ies"}`);
    res.json({ source: "server", ok: true, companyIds, companyId: newDefault });
  } catch (error) {
    console.error("Update user companies failed:", error.message);
    res.status(502).json({ error: "Unable to update company access." });
  }
});

// ── Task evidence + gated completion (Workstream B) ──────────────────────────
async function taskAttachmentCount(taskId) {
  return executeOdoo("ir.attachment", "search_count", [[["res_model", "=", "project.task"], ["res_id", "=", taskId]]]);
}

async function taskMessageCount(taskId) {
  // Count ONLY genuine work updates (tagged 📝). Excludes 💬 chatter (communication only) and
  // untagged system/log notes (assignment, creation) — so neither can satisfy the completion gate.
  const [task] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["message_ids"] });
  const msgIds = task?.message_ids || [];
  if (!msgIds.length) return 0;
  const msgs = await executeOdoo("mail.message", "read", [msgIds], { fields: ["body", "message_type"] });
  return msgs.filter((m) => ["comment", "email"].includes(m.message_type) && /📝/u.test(String(m.body || ""))).length;
}

// THE COMPLETION EVIDENCE GATE — one rule, and it says so.
//
// AUD-R1-B-1. There used to be an apparatus here that appeared to vary the gate by task: a
// `requirementFromTaskName()` that read the 💬/📎 badge, and `evidenceSatisfied()` /
// `evidenceGateError()` branching three ways on the result. None of it was reachable.
// `taskRequirement()` discarded both of its arguments and returned REQ_EITHER unconditionally — which is
// deliberate and correct as a product decision, documented below — so `requirementFromTaskName` had zero
// call sites anywhere in the tree and the other two functions had exactly one live arm each.
//
// R-3a then made this worse rather than better. It restored `evidenceGateError(requires)` in place of a
// hardcoded string and called that "requirement-aware" in a comment, a commit message and a branch
// document. The input is a constant, so the restoration recovered nothing — three tasks carrying the
// three different badges returned byte-identical 409s. Worse, the string it restored says "Add a
// message", and `taskMessageCount()` counts ONLY messages tagged 📝, which the chat box does not add.
// The text it replaced said "Add a work update", which names the affordance that does. So the change was
// measurably worse than its own parent on the only axis that matters to the person reading the error.
//
// The invariant: an error message that names a remedy must be derived from the same predicate that will
// judge the retry, and performing that remedy exactly as written, through a surface the reader actually
// has, must flip the predicate. Corollary: code must not carry an apparatus that claims a distinction it
// cannot make. The apparatus is therefore removed rather than wired — wiring it would change what counts
// as evidence on live tasks, which is a product change and does not belong inside a fix.
//
// REQ_DOC / REQ_MSG / REQ_EITHER stay: they are live for template seeding, the task badge, the estimate
// and PUT validation. They simply do not gate completion. If you want them to, wire
// `evidenceRequirementFor()` below to read the badge and expect a behaviour change on existing tasks.
//
// Every task is completable with either a work update or a document — matching the task panel, which
// shows "needs an update or a document" and accepts either. The 💬/📎 badge is a hint of the preferred
// evidence, never a hard gate: no task is blocked to one kind.
function evidenceSatisfied(msgCount, attCount) {
  return msgCount > 0 || attCount > 0;
}
// Names both surfaces that actually flip evidenceSatisfied(): a 📝 work update (the Activity panel, not
// the chat box) and a file upload. Naming "a message" sends the reader to a surface that cannot succeed.
function evidenceGateError() {
  return "Add a work update or upload a document before completing this task. A plain chat message does not count as a work update.";
}

// Post a chatter message to a task
app.post("/integrations/odoo/tasks/:id/message", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  const body = String(req.body?.body || "").trim();
  if (!Number.isFinite(taskId) || !body) {
    res.status(400).json({ error: "A valid task ID and message body are required." });
    return;
  }
  if (rejectOversizeText(res, body, CHATTER_BODY_MAX, "The message")) return; // AUD-R6-F-14, same class
  if (await rejectUnlessActorMayWriteTask(req, res, taskId)) return;
  const isClient = req.account?.roleKey === "client";
  try {
    // Authorship is SESSION-DERIVED for a client (T1.6-b): the body's actorId / actorName / asClient are
    // ignored, closing the impersonation vector where a client could attribute their post to a staff user
    // id. The author partner is the TASK's own client company, read from Odoo — the write gate above proved
    // the task is the caller's own, so this partner cannot be anyone else's and cannot be spoofed.
    const clientPid = isClient ? await taskClientPartnerId(taskId) : (req.body?.asClient ? await taskClientPartnerId(taskId) : null);
    const actorId = isClient ? null : await odooUserIdForAccount(req.account); // 1862: the session's Odoo user, never the body's
    const messageId = await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs({ body }, actorId, clientPid));
    const author = String(req.account?.name || "").trim() || (isClient ? "The client" : "A teammate"); // 1862: not the body's actorName
    // Mentions are a STAFF feature (mentioning a colleague); a client cannot drive notifications at named
    // users, so they are ignored for a client caller.
    const mentions = !isClient && Array.isArray(req.body?.mentions) ? [...new Set(req.body.mentions.map(String).map((s) => s.trim()).filter(Boolean))] : [];
    let taskName = `#${taskId}`, projectName = "";
    try { const [t] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["name", "project_id"] }); if (t?.name) taskName = t.name.replace(/^[\u{1F4AC}\u{1F4CE}]\s*/u, ""); if (Array.isArray(t?.project_id)) projectName = t.project_id[1] || ""; } catch (e) { /* ignore */ }
    // AUD-R6-N-8: bound by CODE POINT. `slice(0, 90)` cut between the halves of a surrogate pair and put
    // a LONE SURROGATE into the notification tray, which the sink's neutraliser cannot repair — a lone
    // surrogate is in none of Cc/Cf/Zl/Zp, so RECORD_DENIED never matches it, and boundCodePoints runs
    // after the damage. Neutralising at a sink does not make the sink safe if its callers pre-truncate.
    const snippet = boundCodePoints(body, 91);
    if (mentions.length) {
      mentions.forEach((name) => pushNotification({ type: "mention", taskId, targetUser: name, message: `💬 ${notifName(author)} mentioned you on “${notifName(taskName)}”: ${snippet}` }));
    } else {
      pushNotification({ type: "task_message", taskId, message: `New update on “${notifName(taskName)}”` });
    }
    // Completion. A CLIENT "complete" NEVER auto-closes the task (T1.6-b): it requests confirmation from
    // the assigned staff member and the task stays open until they approve it. Telling a client their
    // request is "done" when the firm has not looked at it is a lie the portal used to tell; a pending
    // request is honest. Staff keep the direct-complete path they already had.
    let completed = false, awaitingConfirmation = false;
    if (req.body?.complete) {
      if (isClient) {
        try {
          const entry = await recordTaskApproval(req, { taskId, taskName, projectName, submittedBy: author, source: "client" });
          pushNotification({ type: "approval_requested", taskId, audience: "managers", message: `Client submitted “${notifName(entry.taskName)}” for confirmation` });
          awaitingConfirmation = true;
        } catch (e) { console.error("Portal submit-for-confirmation (message) failed:", e.message); }
      } else {
        try {
          await finalizeTaskComplete(taskId, actorId, clientPid ? "✅ Marked complete from the client portal." : undefined, clientPid);
          // AUD-R1-F-8 / AUD-T1-12: this completion path wrote no ledger entry at all, and it is one of
          // the two a CLIENT can reach. A completion nobody recorded is the gap an audit trail exists to
          // close. The facts of any approval it superseded ride along in their own field.
          clearTaskApproval(req, taskId, "task", `completed task #${taskId} from the client portal (message)`);
          completed = true;
        } catch (e) { console.error("Portal auto-complete (message) failed:", e.message); }
      }
    }
    // publicOnly for clients here too: this echoes the whole thread back after a post, so leaving it out
    // would reopen the internal-note hole one route over now that client writes are live.
    res.status(201).json({ source: "Odoo", messageId, mentioned: mentions, completed, awaitingConfirmation, messages: await fetchOdooMessages("project.task", taskId, { publicOnly: isClient }) });
  } catch (error) {
    console.error("Odoo task message post failed:", error.message);
    res.status(502).json({ error: "Unable to post message to task." });
  }
});

// Upload a document to a task (base64). Stored as a real ir.attachment on the Odoo filestore.
app.post("/integrations/odoo/tasks/:id/attachment", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  const fileName = String(req.body?.fileName || "document").trim();
  const dataBase64 = String(req.body?.data || "");
  if (!Number.isFinite(taskId) || !dataBase64) {
    res.status(400).json({ error: "A valid task ID and base64 file data are required." });
    return;
  }
  if (await rejectUnlessActorMayWriteTask(req, res, taskId)) return;
  const isClient = req.account?.roleKey === "client";
  try {
    // Session-derived authorship, same rule as the message route (T1.6-b): a client's body-supplied
    // actorId / asClient are ignored; the upload is attributed to the task's own client company, read from
    // Odoo behind the ownership gate. Resolved BEFORE the create so the ownership marker can be stamped
    // on the attachment itself (F2) — the delete gate has to read a recorded fact, not infer one.
    const clientPid = isClient ? await taskClientPartnerId(taskId) : (req.body?.asClient ? await taskClientPartnerId(taskId) : null);
    const attachmentId = await executeOdoo("ir.attachment", "create", [{
      name: fileName,
      datas: dataBase64,
      res_model: "project.task",
      res_id: taskId,
      ...(isClient && clientPid ? { description: clientUploadMarker(clientPid) } : {}),
    }]);
    const actorId = isClient ? null : await odooUserIdForAccount(req.account); // 1862: the session's Odoo user, never the body's
    // The attachment is already linked to the task via res_model/res_id (counts as document
    // evidence and shows in the chatter attachment box). Post a plain note so it appears in
    // the activity feed too — do NOT re-link via attachment_ids (Odoo rejects re-linking).
    try {
      await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs({ body: `📎 Document uploaded: ${fileName}` }, actorId, clientPid));
    } catch (noteErr) {
      console.error("Attachment note post failed (non-fatal):", noteErr.message);
    }
    pushNotification({ type: "document_uploaded", taskId, message: `New document uploaded: ${fileName}` });
    // A CLIENT upload requests confirmation; it never auto-closes the task (T1.6-b). Staff keep direct
    // completion.
    let completed = false, awaitingConfirmation = false;
    if (req.body?.complete) {
      if (isClient) {
        try {
          let taskName = `#${taskId}`, projectName = "";
          try { const [t] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["name", "project_id"] }); if (t?.name) taskName = t.name.replace(/^[\u{1F4AC}\u{1F4CE}]\s*/u, ""); if (Array.isArray(t?.project_id)) projectName = t.project_id[1] || ""; } catch (e) { /* ignore */ }
          const entry = await recordTaskApproval(req, { taskId, taskName, projectName, submittedBy: String(req.account?.name || "").trim() || "The client", source: "client" });
          pushNotification({ type: "approval_requested", taskId, audience: "managers", message: `Client submitted “${notifName(entry.taskName)}” for confirmation` });
          awaitingConfirmation = true;
        } catch (e) { console.error("Portal submit-for-confirmation (attachment) failed:", e.message); }
      } else {
        try {
          await finalizeTaskComplete(taskId, actorId, clientPid ? "✅ Marked complete from the client portal." : undefined, clientPid);
          clearTaskApproval(req, taskId, "task", `completed task #${taskId} from the client portal (document)`);
          completed = true;
        } catch (e) { console.error("Portal auto-complete (attachment) failed:", e.message); }
      }
    }
    // publicOnly here too (AUD-T1-02): this echoes the task's attachment list back after an upload, so
    // without it the client would receive the firm's internal-note files in the response to their own
    // POST — the same disclosure as the evidence listing, one surface over.
    res.status(201).json({ source: "Odoo", attachmentId, attachments: await fetchTaskAttachments(taskId, { publicOnly: isClient }), completed, awaitingConfirmation });
  } catch (error) {
    console.error("Odoo task attachment failed:", error.message);
    res.status(502).json({ error: "Unable to upload document to task." });
  }
});

// Evidence (messages + attachments) for the task detail panel
app.get("/integrations/odoo/tasks/:id/evidence", async (req, res) => {
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) {
    res.status(400).json({ error: "A valid task ID is required." });
    return;
  }
  // Wave 2 Leak 1: this returned any tenant's task thread (messages + attachment ids/filenames).
  // It is the paired hole to the attachment-download check — that withholds the BYTES, this handed
  // out the id and filename. Same ownership gate, fail closed.
  if (!(await callerMayAccessTask(req.account, taskId))) {
    res.status(403).json({ error: "You are not authorized to view this task." });
    return;
  }
  try {
    // AUD-T1-02: the SAME publicOnly flag on both halves. Before this, the message half was filtered and
    // the attachment half was not — so the note's text was withheld while its file was listed by id,
    // name, mimetype, size and date, ordered newest-first (a recency oracle for the firm's most recent
    // internal upload), with a working download URL attached.
    const forClient = req.account?.roleKey === "client";
    const [messages, attachments] = await Promise.all([
      fetchOdooMessages("project.task", taskId, { publicOnly: forClient }),
      fetchTaskAttachments(taskId, { publicOnly: forClient })
    ]);
    res.json({ source: "Odoo", messages, attachments });
  } catch (error) {
    console.error("Odoo task evidence fetch failed:", error.message);
    res.status(502).json({ error: "Unable to fetch task evidence." });
  }
});

// T8: named assignment templates (stage -> employee id), reusable across projects.
app.get("/integrations/odoo/named-templates", (req, res) => {
  res.json({ source: "server", templates: namedTemplates });
});
app.post("/integrations/odoo/named-templates", (req, res) => {
  // UID 1450 / R-31 — capability gate. This route was UNGATED: R-30 drove it with a signed-in `auditor`
  // (actions: []), got 200, and read the created template back out of the store. Its PUT and DELETE
  // siblings were gated on createEngagement by R-14 and the POST was left, which is the same per-route
  // rather than per-family reasoning that left POST/DELETE /client-contacts open.
  //
  // createEngagement, because a named template decides what work gets created, and a template edit has
  // already emptied every client portal firm-wide once. Same capability as the two siblings, so the
  // family has one authority rather than three.
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to change service templates." });
    return;
  }
  const name = String(req.body?.name || "").trim();
  if (!name) { res.status(400).json({ error: "A template name is required." }); return; }
  const stagesIn = req.body?.stages && typeof req.body.stages === "object" ? req.body.stages : {};
  const stages = {};
  for (const [stage, uid] of Object.entries(stagesIn)) { const n = Number(uid); if (Number.isFinite(n) && n) stages[stage] = n; }
  const defaultForManagerId = Number(req.body?.defaultForManagerId) || null;
  const namedBefore = namedTemplatesSnapshot();
  // One default per manager — clear it on any other template that currently holds it.
  if (defaultForManagerId) namedTemplates.forEach((t) => { if (Number(t.defaultForManagerId) === defaultForManagerId) t.defaultForManagerId = null; });
  const tpl = { id: ++namedTemplateSeq, name, stages, defaultForManagerId, createdAt: new Date().toISOString() };
  namedTemplates.push(tpl);
  if (namedTemplatesSaveFailed(res, namedBefore)) return;
  appendAudit(req, "template", `saved assignment template "${name}"${defaultForManagerId ? " and set it as a default" : ""}`);
  res.json({ source: "server", template: tpl });
});
// Update a template — used to set/clear its "default for manager" flag (auto-apply on project creation) or rename.
app.put("/integrations/odoo/named-templates/:id", (req, res) => {
  // R-14 (UID 1279) — capability gate. A named template drives what work gets created; renaming one is a configuration write.
  if (R14_DISABLED !== "gate" && !accountCan(req.account, "createEngagement")) { res.status(403).json({ error: "You do not have permission to change service templates." }); return; }
  const id = Number(req.params.id);
  const tpl = namedTemplates.find((t) => t.id === id);
  if (!tpl) { res.status(404).json({ error: "Template not found." }); return; }
  const namedBefore = namedTemplatesSnapshot();
  if (typeof req.body?.name === "string" && req.body.name.trim()) tpl.name = req.body.name.trim();
  let defaultMessage = null;
  if (req.body && Object.prototype.hasOwnProperty.call(req.body, "defaultForManagerId")) {
    const mid = Number(req.body.defaultForManagerId) || null;
    if (mid) namedTemplates.forEach((t) => { if (t.id !== id && Number(t.defaultForManagerId) === mid) t.defaultForManagerId = null; });
    tpl.defaultForManagerId = mid;
    defaultMessage = mid ? `set "${tpl.name}" as a default assignment template` : `cleared the default flag on template "${tpl.name}"`;
  }
  if (namedTemplatesSaveFailed(res, namedBefore)) return;
  if (defaultMessage) appendAudit(req, "template", defaultMessage);
  res.json({ source: "server", template: namedTemplates.find((t) => t.id === id) });
});
app.delete("/integrations/odoo/named-templates/:id", (req, res) => {
  // R-14 (UID 1279) — capability gate. Same store, same authority as the rename above.
  if (R14_DISABLED !== "gate" && !accountCan(req.account, "createEngagement")) { res.status(403).json({ error: "You do not have permission to delete service templates." }); return; }
  const id = Number(req.params.id);
  const removed = namedTemplates.find((t) => t.id === id);
  const namedBefore = namedTemplatesSnapshot();
  namedTemplates = namedTemplates.filter((t) => t.id !== id);
  if (namedTemplatesSaveFailed(res, namedBefore)) return;
  if (removed) appendAudit(req, "template", `deleted assignment template "${removed.name}"`);
  res.json({ source: "server", ok: true });
});
// Audit / activity log feed — newest first. Read by the Settings → Activity Log card.
// The audit log had NO gate at all, and its 2000 entries carry client and project names in plain
// prose — `updated engagement "VAT Return — Nova Plastik"`, `submitted "<task>" for approval`. That
// single endpoint defeats task-level scoping on its own: you can reconstruct the client/project graph
// from the text without reading a single project row.
//
// It CANNOT be row-filtered reliably, because an entry has no structured project or client field —
// only free prose. Parsing that prose to decide visibility would be fragile in exactly the direction
// that fails open (a phrasing the parser misses becomes a leak). So Stage 1 fails closed instead:
// firm-wide roles see the log, everyone else sees only entries attributed to themselves. Giving the
// entries a real project/client field so they can be filtered per row is logged as a follow-up.
// STAGE 1.1: aligned with the UI that renders this log. Stage 1 used ["admin", "manager"], which was
// inconsistent in BOTH directions once measured against the Activity Log card's own gate
// (SettingsView.jsx: {["admin","ceo","coo"].includes(roleKey) && ...}):
//   - `manager` cannot open Settings and never sees the card, yet received the full firm-wide log —
//     reachable only by calling the endpoint directly. Exposure with no purpose, and a client-roster
//     oracle in its own right, since these entries name clients and projects in prose.
//   - `ceo` and `coo` DO see the card, but fell to own-events, so the panel rendered near-empty for
//     the two roles it exists for.
// The set matched the card, so the API and the UI agreed in both directions.
// SETTINGS ADMINISTRATOR-ONLY (2026-09-19): the card now renders for the exact Administrator alone, so
// the firm-wide feed follows it — the same "match the card" rule, applied to the narrower card. ceo and
// coo fall to own-events like everyone else. See settingsAdministratorOnly below.
app.get("/integrations/odoo/audit-log", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 300, 2000);
  const events = auditLog.slice(-limit).reverse();
  if (isExactAdministrator(req.account)) {
    res.json({ source: "server", events });
    return;
  }
  // OWN-EVENTS: THE ID WHEN THERE IS ONE, THE NAME ONLY WHERE THERE IS NOT — AND ONLY BEFORE THE
  // CALLER'S LAST RENAME. Three positions, in order, because the first two were each wrong:
  //   1. name only: a display name is writable by any manageMembers holder with no rank check and no
  //      ledger line, so an account renamed itself to the Administrator and read their entries;
  //   2. id only: correct for everything written from now on, and it orphans EVERY row in the deployed
  //      ledger, which predates the field. On first deploy every non-Administrator's history would read
  //      empty and the response would say withheld: 0. That is the shape of "you have no activity";
  //   3. this: the id decides whenever the entry carries one (nothing can be spoofed into it), and a
  //      legacy row without one falls back to the name — bounded by `nameChangedAt`, so a caller only
  //      matches legacy rows written BEFORE they last took this name. A renamer's clock starts at the
  //      rename, so the entries they renamed themselves to reach are all older than it and excluded.
  // An account that has never been renamed has no stamp and keeps its whole history, which is the point.
  // The same shape guards the notifications fallback (notificationAddressedTo), the subsystem this
  // pattern came from; leaving it correct here and spoofable there was half a fix.
  // Attribution + disclosure live in auditOwnEvents (server/audit-log-ownership.mjs), imported so the
  // identity/recovery grader exercises this exact decision without booting the server.
  //
  // WHAT THE RENAME BOUND COSTS, corrected (1846): an earlier comment here said the loss is DISCLOSED,
  // reasoning only about the A→B→A round trip, whose withheld rows still match the CURRENT name and so are
  // counted in withheldBecause.unattributed. It was false for the plain A→B case: rename once and STAY B,
  // and the legacy rows written under A (id-less, actor = A) match neither the id nor the current name B, so
  // both the ownership filter and withheldBecause.unattributed miss them — the response read `unattributed:
  // 0` over rows that exist and cannot be attributed. withheldBecause.unattributed still counts only the
  // caller's own CURRENT-name rows (it never counts anybody else's), so the A→B loss is disclosed instead by
  // the boolean unattributablePriorNameRows, set when the caller has renamed away from a prior name whose
  // id-less rows can be attributed to nobody. See audit-log-ownership.mjs for why it is a flag, not a count.
  const { mine, withheldUnattributed, unattributablePriorNameRows } = auditOwnEvents(events, req.account);
  // D2 (audit): own-events is NOT a containment boundary on its own. Write authority is unchanged
  // (Stage 2), so a caller holding a write capability can GENERATE own-events naming any client — the
  // entry is theirs, so the actor filter happily returns it, client name and all.
  //
  // Prose cannot be parsed for structure, but it does not need to be: the set of client names is
  // KNOWN. Match each entry against the names of clients OUTSIDE the caller's visible set and withhold
  // it. That is a closed-world check against the roster rather than an open-ended parse, so it fails
  // in the safe direction — an unrecognised string is not a client we have.
  // Deferred (already-logged follow-up): give audit entries a structured client field and filter on
  // that. This holds the line meanwhile; it is not a substitute for the structured fix.
  const foreignNames = await foreignClientNames(req);
  if (foreignNames === null) {
    // Roster unknown ⇒ we cannot tell which entries name a foreign client, so none are returned.
    //
    // EVERY BRANCH THAT WITHHOLDS EMITS THE SAME DISCLOSURE (AUD-R6-F-7). This was the one exit path
    // with no `withheld` key at all — byte-identical to a genuinely empty feed — and it is the path that
    // withholds EVERYTHING. "Visible" was a property of the cheap case and absent from the expensive
    // one, which is precisely the silent lockout the count was added to end.
    res.json({ source: "server", events: [], scoped: "own-events", withheld: mine.length + withheldUnattributed, withheldBecause: { foreignClient: 0, unclassifiable: mine.length, unattributed: withheldUnattributed }, unattributablePriorNameRows, rosterAvailable: false });
    return;
  }
  // ONE ENCODING ON BOTH SIDES, AND THE DATA WITHOUT THE SCHEMA (AUD-R5-B-3 and B-4).
  //
  // Two corrections to the previous pass, which was wrong in BOTH directions at once.
  //
  // UNDER-withheld (B-3): it compared a raw client name against `JSON.stringify(entry)`. JSON escapes,
  // so a client called `Beta "Industries" Ltd` is `Beta \"Industries\" Ltd` in the haystack and the
  // needle never matched — the name leaked. That is the identical defect the credential redactor had,
  // reintroduced forty lines away in the same commit. A redaction predicate whose two inputs are
  // encoded by different functions is not a redaction predicate.
  //
  // OVER-withheld (B-4): serialising the whole entry put the SCHEMA in the haystack, so a client
  // company named "Task", "System" or "Approval" matched every entry's key names and emptied the
  // caller's entire feed. A field name is not evidence about a client.
  //
  // So: walk the entry's string LEAVES — values only, keys never — and put both sides through one
  // normaliser. And because withholding is still a substring heuristic, it is now VISIBLE: the response
  // says how many of the caller's own entries were withheld, so an empty feed is distinguishable from a
  // redacted one. The structured fix (a client field on the entry, filtered on directly) remains the
  // right end state and is unchanged as a follow-up.
  //
  // Three further corrections this round, all of them the same rule — a record this filter cannot READ
  // is a record it cannot CLEAR, so it withholds rather than returns:
  //   • system-authored leaf values are dropped from the haystack entirely (AUD-R6-F-6)
  //   • a leaf the ledger truncated is unclassifiable (AUD-R6-F-11)
  //   • a subtree past the walk's depth bound is unclassifiable (AUD-R6-N-6)
  // and the count now says WHICH, so an operator looking at a short feed has a route from the symptom to
  // the cause rather than only a number.
  const needles = [...foreignNames].filter(Boolean);
  const safe = [];
  let withheldForeign = 0;
  let withheldUnclassifiable = 0;
  for (const e of mine) {
    // `category` is a system-authored value that happens to sit at a top level; excluded by identity for
    // the same reason as the enum values, and excluded per-entry so a category added later is covered.
    const skip = new Set([...SYSTEM_AUTHORED_LEAF_VALUES, String(e.category || "").trim().toLowerCase()]);
    const { leaves, walkTruncated } = stringLeaves(e, { skipValues: skip });
    if (needles.length && (walkTruncated || leaves.some(leafWasTruncated))) { withheldUnclassifiable += 1; continue; }
    const keyed = needles.length ? leaves.map(containmentKey) : [];
    const hit = keyed.length && needles.some((needle) => keyed.some((leaf) => leaf.includes(needle)));
    if (hit) withheldForeign += 1; else safe.push(e);
  }
  res.json({
    source: "server",
    events: safe,
    scoped: "own-events",
    withheld: withheldForeign + withheldUnclassifiable + withheldUnattributed,
    withheldBecause: { foreignClient: withheldForeign, unclassifiable: withheldUnclassifiable, unattributed: withheldUnattributed },
    unattributablePriorNameRows,
    rosterAvailable: true,
  });
});

// Service templates (name + stages→tasks) + a matching Odoo CRM tag. Seeded from built-ins, then create/edit/archive/delete.
function serviceSummary(t) {
  const resolved = resolvedProjectTemplate(t.name);
  const stages = resolved.stages || {};
  return {
    // New CRM, round 1b (Q89): the permanent id, and the CRM's own fields. Neither is read by any
    // project-creation path, which still finds a template by name until round 4a.
    id: isTemplateId(t.id) ? t.id : null,
    crm: crmTemplateFields(t),
    name: t.name,
    stages,
    recurring: Boolean(t.recurring || resolved.recurring),
    archived: Boolean(t.archived),
    builtin: Boolean(t.builtin),
    stageCount: Object.keys(stages).length,
    taskCount: Object.values(stages).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0)
  };
}
function sanitizeServiceStages(stagesIn) {
  const stages = {};
  for (const [stage, tasks] of Object.entries(stagesIn && typeof stagesIn === "object" ? stagesIn : {})) {
    const list = (Array.isArray(tasks) ? tasks : []).map((t) => ({ name: String(t?.name || "").trim(), requires: REQ_TYPES.includes(t?.requires) ? t.requires : REQ_MSG })).filter((t) => t.name);
    const sName = String(stage).trim();
    if (sName && list.length) stages[sName] = list;
  }
  return stages;
}
// SETTINGS IS ADMINISTRATOR-ONLY (operator, 2026-09-19). An INTERIM shape, held while an unchanged Save
// in Settings -> Roles & Positions strips access from every holder of the saved position: telling people
// not to open that screen is not a control, removing their ability to reach it is. Review it again once
// that defect is fixed; it is not meant to become the permanent shape by accident.
//
// WHAT IT COVERS: every route whose only caller is the Settings screen — the role writes, the SMTP
// config (read and write), the automation rules (read and writes) and the service-template writes — plus
// the audit log's firm-wide feed (above) and the page gate in src/lib/permissions.js.
// WHAT IT DELIBERATELY DOES NOT TOUCH: any capability. manageRoles, manageIntegrations, runFirmWideJobs and
// createEngagement keep their meaning everywhere else — runFirmWideJobs and createEngagement gate work
// far outside Settings (CRM, engagements, milestones, closings, named templates, the overdue scan), and
// the stored role rows are shared by several positions each. So this is a check at each Settings route,
// ADDED TO the existing capability gates (which still run first, in the middleware and the route-authority
// wrapper), never in place of them. Reads that other screens
// also consume stay open: GET /roles (rank registry), GET /services (CRM service list), /status.
function settingsAdministratorOnly(req, res) {
  if (isExactAdministrator(req.account)) return false;
  res.status(403).json({ error: "Only the Administrator can use Settings." });
  return true;
}
app.get("/integrations/odoo/services", (req, res) => {
  res.json({ source: "server", services: projectTemplates.map(serviceSummary) });
});
app.post("/integrations/odoo/services", async (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (rejectNonTestServerWrite(res)) return;
  const name = String(req.body?.name || "").trim();
  if (!name) { res.status(400).json({ error: "A service name is required." }); return; }
  if (projectTemplates.some((t) => t.name.toLowerCase() === name.toLowerCase())) { res.status(409).json({ error: "A service with that name already exists." }); return; }
  const stages = sanitizeServiceStages(req.body?.stages);
  if (!Object.keys(stages).length) { res.status(400).json({ error: "Add at least one stage with a task." }); return; }
  // T1.4b: an optional phase declaration per stage key. Absent => every stage is unresolved => the
  // service's tasks stay invisible to the client until phases are declared (fail closed, by design).
  const svc = { id: newTemplateId(), name, stages, builtin: false, archived: false };
  const postedPhases = sanitizeStagePhases(req.body?.stagePhases);
  if (!postedPhases.ok) { res.status(400).json({ error: stagePhaseConflictError(postedPhases.conflicts) }); return; }
  if (postedPhases.value) svc.stagePhases = postedPhases.value;
  // Built before the gate so the gate sees exactly what would be stored.
  const effect = phaseEffectDetail([...projectTemplates, svc]);
  if (rejectUnlessMayChangePhaseEffect(req, res, [...projectTemplates, svc])) return;
  projectTemplates.push(svc);
  if (serviceTemplatesSaveFailed(res, () => { const i = projectTemplates.indexOf(svc); if (i >= 0) projectTemplates.splice(i, 1); })) return;
  // R-11 R-1: SAY WHAT THE CHANGE DID TO THE CLIENT PORTAL. The ledger recorded only `created service
  // "X" with N stage(s)`, so an operator investigating "why is the client portal empty" found a line
  // about a service being created. The effect is what they need, and it was already computed.
  appendAudit(req, "service", `created service "${name}" with ${Object.keys(stages).length} stage(s)`
    + (effect.length ? ` — client visibility changed for ${effect.length} stage name(s): `
        + effect.map((c) => `"${c.stage}" ${c.from}→${c.to}`).join(", ") : ""));
  res.json({ source: "server", service: serviceSummary(svc), phaseEffect: effect });
});
app.put("/integrations/odoo/services/:name", async (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (rejectNonTestServerWrite(res)) return;
  const target = req.params.name;
  const t = projectTemplates.find((x) => x.name === target);
  if (!t) { res.status(404).json({ error: "Service not found." }); return; }
  const newName = (String(req.body?.name || target).trim()) || target;
  if (newName.toLowerCase() !== target.toLowerCase() && projectTemplates.some((x) => x.name.toLowerCase() === newName.toLowerCase())) { res.status(409).json({ error: "A service with that name already exists." }); return; }
  const stages = sanitizeServiceStages(req.body?.stages);
  if (!Object.keys(stages).length) { res.status(400).json({ error: "Add at least one stage with a task." }); return; }
  // T1.4b: `stages` is replaced WHOLESALE below, so the phase declaration MUST be handled explicitly.
  // Without this, an ordinary edit (even a pure rename) silently erases every phase for this service, and
  // all of its collection stages go unresolved — the client's documents card empties with no error
  // anywhere. A supplied map wins; otherwise the existing one is carried forward. Either way it is pruned
  // to the stages that still exist, so a removed stage cannot leave a stale phase.
  //
  // The result is computed PURELY, before anything is mutated, for two reasons: `t` is the live object in
  // projectTemplates so a refusal after `t.name = …` would leave a half-applied edit behind a 403; and
  // the authority gate has to see the map AFTER pruning. Gating on the supplied map alone was walked past
  // by submitting it unchanged while dropping a stage from `stages` — the prune then deleted a
  // declaration, handing the name to a rival template that declared it "collection".
  let nextPhases = null;
  {
    const supplied = sanitizeStagePhases(req.body?.stagePhases);
    if (!supplied.ok) { res.status(400).json({ error: stagePhaseConflictError(supplied.conflicts) }); return; }
    // R-11 R-1 — THE DECISION ON EXISTING COLLISIONS, stated rather than taken quietly.
    //
    // A template stored before the fold may carry BOTH "Data Collection" and "data collection". Folding
    // it here would let one silently win, which is the auto-pick failure in a new place. So a stored
    // collision REFUSES this edit and names it: the operator resolves it deliberately, in their own
    // template, and nothing is migrated behind their back.
    //
    // Chosen over a migration because a migration has to pick, and there is no basis to prefer either
    // declaration — they are equally authored. Refusing costs one edit; picking wrong silently changes
    // what every client sees. No production deployment exists, so the refusal blocks nobody today.
    const storedNorm = sanitizeStagePhases(t.stagePhases);
    if (!storedNorm.ok) {
      res.status(409).json({ error: stagePhaseConflictError(storedNorm.conflicts, `the stored template "${t.name}"`),
        code: "STORED_STAGE_PHASE_CONFLICT", conflicts: storedNorm.conflicts });
      return;
    }
    const base = supplied.value || storedNorm.value;
    if (base) {
      // The prune compares FOLDED to FOLDED. `stages` keys are raw stage names and `base` keys are
      // folded, so a raw hasOwnProperty check would prune every declaration away and silently empty the
      // map — the same end state as the defect, reached by the fix.
      const stageKeys = new Set(Object.keys(stages).map((s) => String(s).trim().toLowerCase()));
      const kept = {};
      for (const [k, v] of Object.entries(base)) {
        if (stageKeys.has(String(k).trim().toLowerCase()) && PORTAL_PHASES.includes(v)) kept[String(k).trim().toLowerCase()] = v;
      }
      nextPhases = Object.keys(kept).length ? kept : null;
    }
  }
  {
    const nextT = { ...t, name: newName, stages };
    if (nextPhases) nextT.stagePhases = nextPhases; else delete nextT.stagePhases;
    if (rejectUnlessMayChangePhaseEffect(req, res, projectTemplates.map((x) => (x === t ? nextT : x)))) return;
  }
  const priorT = { ...t }; // every field below is replaced, not mutated in place, so a shallow copy restores it
  const prevName = t.name;
  t.name = newName;
  t.stages = stages;
  if (nextPhases) t.stagePhases = nextPhases; else delete t.stagePhases;
  delete t.cloneOf; // an edited template carries its own explicit checklist (breaks any clone link)
  if (typeof req.body?.recurring === "boolean") t.recurring = req.body.recurring;
  if (serviceTemplatesSaveFailed(res, () => { for (const k of Object.keys(t)) delete t[k]; Object.assign(t, priorT); })) return;
  appendAudit(req, "service", `edited service "${prevName}"${newName !== prevName ? ` → "${newName}"` : ""}`);
  res.json({ source: "server", service: serviceSummary(t) });
});
app.patch("/integrations/odoo/services/:name/archive", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (rejectNonTestServerWrite(res)) return;
  const t = projectTemplates.find((x) => x.name === req.params.name);
  if (!t) { res.status(404).json({ error: "Service not found." }); return; }
  const wanted = req.body?.archived === false ? false : true;
  // AUD-T1-01, second pass — THE FOURTH FAMILY MEMBER. The first remediation gated POST/PUT/DELETE and
  // claimed "all three mutating members". Archiving is the fourth, and it is an authorization input for
  // the same reason the phase map is: resolveStagePhaseByName SKIPS archived templates, so toggling this
  // flag moves a whole declaration in or out of force. UN-archiving a template that declares a stage
  // "collection" can therefore turn the firm's internal work client-readable — the reported escalation,
  // reached through a sibling route. (The outer matcher now also requires `createEngagement`, so a zero-capability
  // employee cannot reach this handler at all.)
  //
  // The manageRoles tier is applied by EFFECT, not by guessing: we compare the effective phase set before
  // and after the toggle. Archiving a service whose declarations are duplicated by an active template —
  // or which declares nothing — changes nothing a client can see, and stays a plain configuration act a
  // template editor may perform. This also covers the OTHER direction the re-audit found: because R-1b
  // made phases re-derive from live templates on every read, archiving can now take a client's
  // collection portal DARK. That is a denial rather than a disclosure, but it is still a change to what
  // an external party may see, so it sits behind the same tier.
  if (Boolean(t.archived) !== wanted
      && rejectUnlessMayChangePhaseEffect(req, res, projectTemplates.map((x) => (x === t ? { ...x, archived: wanted } : x)))) return;
  const hadArchived = Object.prototype.hasOwnProperty.call(t, "archived"); const priorArchived = t.archived;
  t.archived = wanted;
  if (serviceTemplatesSaveFailed(res, () => { if (hadArchived) t.archived = priorArchived; else delete t.archived; })) return;
  appendAudit(req, "service", `${t.archived ? "archived" : "restored"} service "${t.name}"`);
  res.json({ source: "server", service: serviceSummary(t) });
});
app.delete("/integrations/odoo/services/:name", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (rejectNonTestServerWrite(res)) return;
  const idx = projectTemplates.findIndex((t) => t.name === req.params.name);
  // New CRM, round 1b (Q89): opportunities link a template by its permanent id, so deleting a linked one
  // would leave them naming nothing. Refused, with archive as the way forward. While the CRM store is
  // unavailable its references cannot be checked, so the delete is refused then too.
  if (idx >= 0) {
    if (crmUnavailable) { res.status(503).json({ code: "CRM_STORE_UNAVAILABLE", error: CRM_ERRORS.CRM_STORE_UNAVAILABLE }); return; }
    const linkedId = projectTemplates[idx]?.id;
    if (isTemplateId(linkedId) && crmRecords.some((r) => r.kind === "opportunity" && r.templateId === linkedId)) {
      res.status(409).json({ code: "TEMPLATE_IN_USE", error: CRM_ERRORS.TEMPLATE_IN_USE });
      return;
    }
  }
  // Deleting a template removes every declaration it carried at once, so it reaches the effective phase
  // set as surely as an edit does — a manager could delete the template that declared a stage "internal"
  // and let a rival template's "collection" become the sole answer. Same gate as the other three.
  if (idx >= 0 && rejectUnlessMayChangePhaseEffect(req, res, projectTemplates.filter((_, i) => i !== idx))) return;
  if (idx >= 0) {
    const [removed] = projectTemplates.splice(idx, 1);
    if (serviceTemplatesSaveFailed(res, () => { projectTemplates.splice(idx, 0, removed); })) return;
  }
  appendAudit(req, "service", `deleted service "${req.params.name}"`);
  res.json({ source: "server", ok: true });
});

// T10/T5: SMTP / email config (password write-only — never returned).
app.get("/integrations/odoo/email-config", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  const { pass, ...rest } = emailConfig;
  res.json({ source: "server", config: { ...rest, hasPassword: Boolean(pass) } });
});
app.put("/integrations/odoo/email-config", (req, res) => {
  // R-14 (UID 1279) — capability gate. Repointing outbound mail is a firm-wide configuration write. It ARMS the moment SMTP is
  // configured: until then there are no credentials to steal, after that any staff account could redirect
  // the firm's mail. Gated before that, not after.
  if (settingsAdministratorOnly(req, res)) return;
  if (R14_DISABLED !== "gate" && !accountCan(req.account, "manageIntegrations")) { res.status(403).json({ error: "You do not have permission to change the firm's email configuration." }); return; }
  const b = req.body || {};
  emailConfig = {
    ...emailConfig,
    host: String(b.host ?? emailConfig.host),
    port: Number(b.port) || emailConfig.port,
    secure: Boolean(b.secure),
    user: String(b.user ?? emailConfig.user),
    fromName: String(b.fromName ?? emailConfig.fromName),
    fromEmail: String(b.fromEmail ?? emailConfig.fromEmail),
  };
  if (typeof b.pass === "string" && b.pass.length) emailConfig.pass = b.pass;
  saveEmailConfig();
  appendAudit(req, "email", `updated SMTP / email settings (host ${emailConfig.host || "—"})`);
  const { pass, ...rest } = emailConfig;
  res.json({ source: "server", config: { ...rest, hasPassword: Boolean(pass) } });
});

// T5: invites + accounts (signup / sign-in)
// APP_BASE_URL is now READ. It was documented in .env.example as "Base URL used to build invite links"
// and referenced nowhere, so the link's host came from whatever Host header the operator's browser
// happened to send — invite from 127.0.0.1 and the recipient gets a link only that machine resolves.
// With no SMTP the link is hand-delivered, so a wrong host is a silent failure rather than a bounced
// email. Set it to pin the host; leave it unset and the previous request-derived behaviour applies.
function inviteBaseUrl(req) {
  const configured = String(process.env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.headers.host || "localhost:5174";
  return `${proto}://${host}`;
}
// publicAccount is async (it derives clientName from clientId), so this must await the whole map —
// `accounts.map(publicAccount)` yields an array of PROMISES, which JSON.stringify renders as {}.
// NOTE for future edits: this is a BARE REFERENCE, not a call, so it is invisible to a
// `publicAccount(` grep — that is exactly how it was missed when publicAccount became async.
// STAGE 1.1: the roster is readable, the CLIENT IDENTITY on it is not.
// Stage 1 allowlisted this route under the header "SAFE — carry no project/task/client-scoped rows",
// which was simply false: publicAccount spreads `clientId` AND resolves it to the client's company
// name via a live Odoo read (clientCompanyDisplayName), so every client holding a portal login was
// enumerable here by name. That was a field-level miss behind a correct-looking route-level call.
//
// Not made admin-only, deliberately: Org & Teams member management is held by coo/cfo/hr_head/
// operations, all of which are SCOPED roles, so admin-only would break a surface those roles are
// supposed to have. Stripping the two client fields closes the oracle and costs member management
// nothing — it never displays clientId or clientName.
// (publicAccount still performs its lookup before we drop the field; correctness first. If that read
// ever shows up in a profile, skip it for scoped callers rather than caching a client name here.)
app.get("/integrations/odoo/accounts", async (req, res) => {
  if (!["viewOrganization", "viewClosings"].some((capability) => accountCan(req.account, capability))) {
    res.status(403).json({ error: "The account directory is not available for this account.", code: "CAPABILITY_DISABLED" }); return;
  }
  // R-1a: the roster carries each account's resolved Odoo identity, so the Organization view can join
  // the Odoo directory to dashboard accounts on a key the SERVER resolved. `odooUserId` is a
  // `res.users` id — NOT an `hr.employee` id; the directory's own rows carry `userId` for the same
  // record, which is what makes the join exact.
  //
  // Enriched HERE and not inside publicAccount deliberately. publicAccount has six call sites including
  // /me and sign-in, and this costs an Odoo round-trip per account on a cache miss — putting an Odoo
  // dependency on the authentication path to serve a roster the sign-in response never renders.
  const rows = await Promise.all(accounts.map(async (a) => {
    const link = await odooUserLinkForAccount(a);
    return { ...(await publicAccount(a)), odooUserId: link.uid, odooUserLink: link.status };
  }));
  const accountCompanyId = Number(req.account?.companyId);
  const companyRows = !isExactAdministrator(req.account) && Number.isSafeInteger(accountCompanyId) && accountCompanyId > 0
    ? rows.filter((row) => Number(row.companyId) === accountCompanyId)
    : rows;
  if (isFirmWideRole(req.account)) { res.json({ source: "server", accounts: companyRows }); return; }
  // D1 (audit): stripping clientId + clientName was NOT enough, because publicAccount spreads `...rest`
  // and a client login's DISPLAY NAME *is* the client — /portal/prepare creates them with
  // `name: clientName`. The client name simply moved from one field to another. Its `email` is the
  // client contact's address too, and `invitedBy`/`role` can carry it as well.
  //
  // So drop the whole ROW rather than masking fields. Field-by-field masking is what produced this
  // defect: each pass closes the field someone thought of and leaves the next one. A scoped caller
  // gets the STAFF roster, which is all member management ever needed — Org & Teams never renders a
  // client row's client identity, and managing client logins is an administrator's job.
  const staffOnly = companyRows.filter((a) => a.roleKey !== "client").map(({ clientId, clientName, ...rest }) => rest);
  res.json({ source: "server", accounts: staffOnly, scoped: "client-rows-withheld" });
});
// T1.3: the client-company picker's source. Lists Odoo client COMPANIES (res.partner, is_company) so a
// provisioner can bind a client login to the company whose data it may see. Gated on manageMembers —
// the SAME authority that edits accounts — so it is not a client-roster oracle for ordinary staff.
app.get("/integrations/odoo/client-companies", async (req, res) => {
  if (!accountCan(req.account, "manageMembers")) { res.status(403).json({ error: MEMBER_MGMT_ERROR }); return; }
  try {
    // R-8d R-2 — SAY WHEN THE LIST IS NOT THE WHOLE LIST.
    //
    // The gate (clientCompanyAmbiguity) refuses when its scan hits the bound, on the principle that a
    // question not fully asked is not a clean answer. This endpoint used the same bound and said
    // nothing, so a company present in Odoo could be absent from the picker for no visible reason —
    // the same question given two opposite treatments in one commit.
    //
    // A count alongside the page is what makes "not in the list" distinguishable from "not on this page
    // of the list". It costs one extra query and is the only way the operator can tell the difference.
    const COMPANY_PAGE = 500;
    const domain = [["is_company", "=", true]];
    const total = await executeOdoo("res.partner", "search_count", [domain]);
    const rows = await searchReadOdoo("res.partner", domain, ["id", "name"], { limit: COMPANY_PAGE, order: "name asc" });
    // R-8b — SHOW the ambiguity, do not hide it. Omitting the colliding rows would leave an operator
    // hunting for a company they can see in Odoo but not in this list, which is the silent-omission
    // class closed four times on this workstream. Both rows are listed, both are marked, and both are
    // unselectable with a reason the operator can act on.
    //
    // Grouped here rather than by calling the gate per row: one fold over the list answers it for
    // every row, and the picker must not issue N queries to render N options.
    const byKey = new Map();
    for (const r of rows) {
      const key = companyAmbiguityKey(r.name);
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(Number(r.id));
    }
    const companies = rows.map((r) => {
      const ids = byKey.get(companyAmbiguityKey(r.name)) || [];
      if (ids.length > 1) {
        return { id: r.id, name: r.name || "", selectable: false,
          conflictsWith: ids.filter((x) => x !== Number(r.id)),
          conflictReason: ambiguousCompanyError(ids.slice().sort((a, b) => a - b)) };
      }
      return { id: r.id, name: r.name || "", selectable: true };
    });
    // `truncated` is derived from the COUNT, not from `rows.length === limit`. A list of exactly 500
    // companies would otherwise report itself truncated forever, and an operator who learns the warning
    // is sometimes wrong stops reading it.
    const shown = companies.length;
    const totalCount = Number.isFinite(Number(total)) ? Number(total) : shown;
    res.json({ source: "Odoo", companies, total: totalCount, shown, truncated: totalCount > shown, limit: COMPANY_PAGE });
  } catch (error) {
    // Best-effort: an Odoo outage yields an empty list with a reason, never a 500 — the picker shows
    // "couldn't load" instead of wedging the whole member dialog.
    res.json({ source: "Odoo", companies: [], error: error.message || "Could not load client companies." });
  }
});
app.post("/integrations/odoo/invites", async (req, res) => {
  if (containsSecurityRank(req.body)) { res.status(400).json({ error: "Security rank is immutable." }); return; }
  const name = String(req.body?.name || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const role = String(req.body?.role || "").trim() || "Team Member";
  const requestedRoleKey = String(req.body?.roleKey || "employee").trim();
  const roleTemplateKey = String(req.body?.roleTemplateKey || LEGACY_ROLE_TEMPLATE[requestedRoleKey] || "staff_basic").trim();
  const position = String(req.body?.position || role).trim();
  const companyId = Number(req.body?.companyId);
  const allowedPages = Array.isArray(req.body?.allowedPages) ? req.body.allowedPages.map(String) : null;
  if (!name || !email) { res.status(400).json({ error: "Name and email are required." }); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { res.status(400).json({ error: "Enter a valid email address." }); return; }
  if (!ROLE_TEMPLATE_BY_KEY[roleTemplateKey]) { res.status(400).json({ error: "Unknown role template." }); return; }
  const roleKey = TEMPLATE_LEGACY_ROLE[roleTemplateKey] || requestedRoleKey;
  if (req.account?.roleKey !== "admin" && roleTemplateKey !== accountRoleTemplateKey({ roleKey: requestedRoleKey })) {
    res.status(403).json({ error: "Only an Administrator may select a canonical role template." }); return;
  }
  if (roleTemplateKey !== "client" && (!Number.isSafeInteger(companyId) || companyId <= 0)) {
    res.status(400).json({ error: "Exactly one company is required for a staff account." }); return;
  }
  if (req.account?.roleKey !== "admin" && Number.isSafeInteger(companyId) && !sameCompany(req.account, companyId)) {
    res.status(403).json({ error: "You can only provision accounts in your own company." }); return;
  }
  const capabilityOverrides = sanitizeCapabilityOverrides(req.body?.capabilityOverrides);
  if (!capabilityOverrides) { res.status(400).json({ error: "Capability overrides must contain exact, unique allow and deny arrays of known capability names." }); return; }
  if ((capabilityOverrides.allow.length || capabilityOverrides.deny.length) && req.account?.roleKey !== "admin") {
    res.status(403).json({ error: "Only an Administrator may set account capability overrides." }); return;
  }
  // T1.3: resolve + verify the client company id for a provisioned login BEFORE any account is written.
  // Rejected only when Odoo can confirm the id is not a company; an outage lets the shape-checked id through.
  const clientCheck = await verifyClientCompanyId(req.body?.clientId);
  if (!clientCheck.ok) { res.status(400).json({ error: clientCheck.reason }); return; }
  let inviteToken = null;
  // Company + normalized email is the roster identity. Display names are never an account join key.
  let account = accounts.find((a) => String(a.email || "").trim().toLowerCase() === email && Number(a.companyId || 0) === Number(companyId || 0));
  // Role split: a DISABLED account is switched back on only by the Administrator (POST /accounts/:id/status).
  // Re-inviting it would re-activate it through a door every member manager holds.
  if (account?.status === "disabled") { res.status(409).json({ error: "This account is disabled. The Administrator must enable it before it can be invited again.", code: "ACCOUNT_DISABLED" }); return; }
  // THE SAME grant boundary as PUT /accounts/:id. This endpoint writes roleKey too — on BOTH paths,
  // since it re-invites an existing account as well as creating a new one — and it was the hole that
  // reopened the account takeover after PUT was hardened: a manageRoles holder invited ITSELF as
  // "admin" and got full access. Re-inviting an existing account is a role change, so that account's
  // current role is part of the check (invite must not become a way to demote an admin either).
  const grantError = roleGrantError(req.account, roleKey, account?.roleKey);
  if (grantError) { res.status(403).json({ error: grantError }); return; }
  const resolvedRoleKey = resolveRoleKey(roleKey);
  if (account && wouldRemoveLastAdmin(account, resolvedRoleKey)) { res.status(400).json({ error: "Can't demote the last administrator account." }); return; }
  const priorAccounts = accounts.map((row) => JSON.parse(JSON.stringify(row))); const priorAccountSeq = accountSeq;
  const priorAudit = { entries: auditLog.map((row) => ({ ...row })), seq: auditSeq };
  const accountSnapshots = workspaceSnapshots([ACCOUNTS_PATH, AUDIT_LOG_PATH]);
  const rollbackInvite = () => {
    restoreWorkspaceSnapshots(accountSnapshots); accounts = priorAccounts; accountSeq = priorAccountSeq;
    auditLog = priorAudit.entries; auditSeq = priorAudit.seq;
  };
  // CHAIN B: re-inviting an ACTIVE account was a password takeover. This stamped a fresh token onto
  // an account already in use — the status guard below protected the STATUS, never the TOKEN — and
  // /invites/:token/complete is deliberately unauthenticated, so whoever held that token could set
  // the account's password and sign in as them. It bypassed the resetPassword capability and its
  // rank bound entirely, and skipped that path's forensics: no destroyAccountSessions, and the audit
  // line read "invited" rather than a security event. An active account's credentials change through
  // the reset path or not at all.
  if (account && account.status === "active") {
    res.status(400).json({ error: "That person already has an active account. Use Reset password to issue new credentials." });
    return;
  }
  if (account) {
    // A re-invite can rename too, so it stamps the same way PUT /accounts/:id does — see nameChangedAt.
    if (name !== account.name) account.nameChangedAt = new Date().toISOString();
    account.name = name; account.role = role; account.position = position; account.roleKey = resolvedRoleKey; account.roleTemplateKey = roleTemplateKey; account.capabilityOverrides = capabilityOverrides;
    if (Number.isSafeInteger(companyId) && companyId > 0) account.companyId = companyId;
    account.positionKey = positionKeyForAccount(account);
    if (allowedPages) account.allowedPages = allowedPages;
    // Re-invite updates the client binding only when the caller sent one, mirroring PUT /accounts/:id's
    // `"clientId" in body` guard so an omitted field never clobbers an existing association.
    if ("clientId" in (req.body || {})) {
      // R-8c: the assignment runs through the binder, which re-runs the gate. The earlier
      // verifyClientCompanyId at the top of this handler is NOT redundant — it refuses before any field
      // on `account` is mutated, so a rejected bind cannot leave a half-updated object in the in-memory
      // roster for a concurrent request to persist. The second read is what makes the ASSIGNMENT gated
      // rather than trusting whoever wrote the route to have checked first.
      const bound = await bindClientCompany(account, req.body.clientId);
      if (!bound.ok) { res.status(400).json({ error: bound.reason }); return; }
    }
    // T1.5 — THE INVARIANT: a non-client account never holds portal categories, whatever the caller sent
    // or omitted. This route writes roleKey on BOTH branches, so it can DEMOTE; a presence-guard alone
    // would leave a stale grant on a now-staff account, which a later promotion silently resurrects.
    // PUT /accounts/:id enforces the identical invariant — the two writers must not disagree.
    if (resolvedRoleKey !== "client") account.portalCategories = null;
    else if ("portalCategories" in (req.body || {})) account.portalCategories = sanitizePortalCategories(req.body.portalCategories);
    inviteToken = issueInvitationToken(account);
    account.status = "invited";
  } else {
    // clientId (T1): the Odoo company this login represents. Absent/null ⇒ no client association ⇒
    // client-scoped reads fail closed. Data reference only — never part of authentication. The value is
    // the VERIFIED company id (verifyClientCompanyId above), not the raw body field.
    // invitedBy is the SESSION's identity, not a body field — it is the forensic record of who
    // introduced this account, and a caller must not be able to sign someone else's name to it.
    // T1.5: portalCategories is stored ONLY for a client role, and null (absent) means the default —
    // both sections — so an operator who ticks nothing on a non-client account stores nothing at all.
    // The id comes from the persisted sequence, never from "highest surviving id + 1" — see
    // allocateAccountId. A refusal here means the mark could not be written, and an id that is not
    // recorded is the one that gets issued twice.
    const allocatedId = allocateAccountId();
    if (allocatedId === null) { res.status(500).json({ error: "The invitation could not be saved." }); return; }
    // nameChangedAt at CREATION, not only on rename: the fallback means "rows written since this account
    // took this name", and an account created with a name somebody else used to have would otherwise
    // match their whole legacy history. A new account's clock starts when it is created.
    account = { id: allocatedId, name, nameChangedAt: new Date().toISOString(), email, role, position, roleKey: resolvedRoleKey, roleTemplateKey,
      companyId: Number.isSafeInteger(companyId) && companyId > 0 ? companyId : null,
      capabilityOverrides, rosterListed: Boolean(req.body?.rosterListed),
      allowedPages: allowedPages || null, clientId: null, portalCategories: resolvedRoleKey === "client" ? sanitizePortalCategories(req.body?.portalCategories) : null, status: "invited", passwordHash: null, createdAt: new Date().toISOString(), invitedBy: String(req.account?.name || "") };
    account.positionKey = positionKeyForAccount(account);
    inviteToken = issueInvitationToken(account);
    accounts.push(account);
      // R-8c: created with clientId null, then BOUND through the one gated path. Setting it in the
      // literal above would have been a fourth assignment site outside the binder — the exact shape
      // this ticket exists to remove. A failure here returns before saveAccounts(), so nothing reaches
      // disk; the account is popped so the in-memory roster does not keep an unbound stub either.
      if ("clientId" in (req.body || {})) {
        const bound = await bindClientCompany(account, req.body.clientId);
        // R-8d R-3 (UID 1407): remove THIS account by identity, never the last element by position.
        // `pop()` removes whatever is at the end, and after the `await` above that need not be the
        // account this request pushed — a concurrent invite could have appended its own in between,
        // and the rollback would then delete a stranger's account while leaving this one bound.
        //
        // Not reproduced across 12 rounds at 0-8 ms staggers with real socket concurrency, and the
        // reason is structural rather than luck: the early verifyClientCompanyId refuses before the
        // push, so this line is reachable only when the two verifications DISAGREE, which needs Odoo
        // state to change mid-request. Latent and narrow — and one line either way, so it is written
        // the way that does not depend on that argument holding.
        if (!bound.ok) {
          const at = accounts.indexOf(account);
          if (at !== -1) accounts.splice(at, 1);
          res.status(400).json({ error: bound.reason });
          return;
        }
      }
  }
  if (!saveAccounts()) { rollbackInvite(); res.status(500).json({ error: "The invitation could not be saved." }); return; }
  const inviteAudit = appendAudit(req, "invite", `invited account #${account.id} in company #${account.companyId || 0} as ${roleTemplateKey}`,
    { accountId: account.id, companyId: account.companyId || null, roleTemplateKey });
  if (!inviteAudit.durable) { rollbackInvite(); res.status(500).json({ error: "The invitation was rolled back because its audit record could not be saved." }); return; }
  const inviteLink = `${inviteBaseUrl(req)}/?invite=${inviteToken}`;
  const mail = await sendInviteEmail(account, inviteLink);
  // THE TOKEN IS A CREDENTIAL — it is not returned to the caller. /invites/:token/complete is
  // unauthenticated by design (the invitee isn't signed in yet), so anyone holding the token can set
  // that account's password. Handing it back in the response body made the INVITER able to complete
  // the invite themselves, which is the puppet half of Chain A: mint an account, activate it without
  // ever seeing an inbox, and act through it. It goes to the invitee's email or nowhere.
  // If delivery failed the account stays "invited" with no live session anywhere, and re-inviting it
  // is still permitted (only ACTIVE accounts are refused above), so fixing SMTP and re-sending is the
  // recovery path — nothing is left dangling.
  res.json({ source: "server", account: await publicAccount(account), emailed: mail.emailed, emailReason: mail.reason || null });
});
// Invite tokens expire. Defence in depth: these two routes are unauthenticated and the token is the
// ONLY thing standing between a caller and setting an account's password, so a token that lives
// forever is a permanent credential sitting in an inbox. An expired token is treated exactly like an
// absent one — the response must not reveal that the address exists.
function liveInvite(token) {
  const tokenHash = hashResetToken(token);
  const a = accounts.find((x) => x.inviteTokenHash === tokenHash && x.inviteTokenAction === INVITE_ACTION && !x.inviteUsedAt);
  if (!a || a.status === "disabled") return null;   // a disabled account is not completed through an old link
  const expires = Date.parse(a.inviteExpiresAt || "");
  if (!Number.isFinite(expires) || expires <= Date.now()) return null;
  return a;
}
app.get("/integrations/odoo/invites/:token", (req, res) => {
  const a = liveInvite(req.params.token);
  if (!a) { res.status(404).json({ error: "This invitation is invalid, expired or has already been used." }); return; }
  res.json({ source: "server", invite: { name: a.name, email: a.email, role: a.role, roleKey: a.roleKey } });
});
// 1811 / 1853: the sign-up form sends `confirmation` and the password meets the same rule as a reset. A tab opened
// before this build sends no `confirmation`; it is told to reload (400, nothing changes, the invite stays usable)
// rather than "Passwords do not match." about two fields that did match.
const INVITE_FORM_OUT_OF_DATE = "This sign-up page is out of date. Reload the page, then choose your password again.";
app.post("/integrations/odoo/invites/:token/complete", (req, res) => {
  const a = liveInvite(req.params.token);
  if (!a) { res.status(404).json({ error: "This invitation is invalid, expired or has already been used." }); return; }
  const password = String(req.body?.password || "");
  if (typeof req.body?.confirmation !== "string") { res.status(400).json({ error: INVITE_FORM_OUT_OF_DATE }); return; }
  const prior = { passwordHash: a.passwordHash, status: a.status, inviteUsedAt: a.inviteUsedAt };
  const passwordError = setAccountPassword(a, password, req.body.confirmation);
  if (passwordError) { res.status(400).json({ error: passwordError }); return; }
  a.status = "active";
  a.inviteUsedAt = new Date().toISOString();
  if (!saveAccounts()) { Object.assign(a, prior); res.status(500).json({ error: "Could not complete the invitation." }); return; }
  res.json({ source: "server", ok: true, email: a.email });
});
app.put("/integrations/odoo/accounts/:id", async (req, res) => {
  // INNER authorization — load-bearing, NOT a duplicate of the outer matcher. This handler previously
  // had NO check of its own, so the outer path-regex was its only gate; the moment a request reached
  // it by a route variant the guard did not match (a trailing slash), it wrote roleKey straight from
  // the body and turned a manager into an admin. A handler that mutates privileges must prove
  // authority itself, so it is safe no matter how it was reached. Runs before the lookup so a
  // non-authorized caller cannot probe which account ids exist.
  if (!accountCan(req.account, "manageMembers")) { res.status(403).json({ error: MEMBER_MGMT_ERROR }); return; }
  if (containsSecurityRank(req.body)) { res.status(400).json({ error: "Security rank is immutable." }); return; }
  const a = accounts.find((x) => x.id === Number(req.params.id));
  if (!a) { res.status(404).json({ error: "Account not found." }); return; }
  if (memberOutsideCompany(req.account, a)) { res.status(403).json({ error: MEMBER_COMPANY_ERROR }); return; } // 1841
  // VALIDATE BEFORE MUTATING. `a` is the live shared account object, so a request that is going to be
  // rejected must not leave a half-applied name/role behind.
  //
  // roleKey is checked ONLY when the body carries it. That is load-bearing, not an optimisation: the
  // client used to send roleKey on every save, so a pure rename went through the grant boundary and a
  // ceo editing an admin member's NAME was rejected with "only an administrator can grant or remove
  // all-access positions" — the reported bug. The client now omits roleKey unless the position is
  // actually changing (src/App.jsx submitMemberInvite), so renames skip this block entirely while a
  // real role change still faces the full boundary. Both halves are required: if a client ever sends
  // an unchanged roleKey again, the guard below still fires and correctly refuses.
  let nextRoleKey = null;
  if (typeof req.body?.roleKey === "string") {
    const err = roleGrantError(req.account, req.body.roleKey, a.roleKey);
    if (err) { res.status(403).json({ error: err }); return; }
    nextRoleKey = resolveRoleKey(req.body.roleKey);
    if (wouldRemoveLastAdmin(a, nextRoleKey)) { res.status(400).json({ error: "Can't demote the last administrator account." }); return; }
  }
  let nextCapabilities = null;
  if (Object.prototype.hasOwnProperty.call(req.body || {}, "capabilities")) {
    const capabilities = validateCapabilityArray(req.body.capabilities, { allowed: GRANTABLE_CAPABILITIES });
    if (!capabilities) { res.status(400).json({ error: "Capabilities must be an exact array of unique known grantable capability names." }); return; }
    const err = capabilityGrantError(req.account, a, capabilities);
    if (err) { res.status(403).json({ error: err }); return; }
    nextCapabilities = capabilities;
  }
  let nextCapabilityOverrides = null;
  if ("capabilityOverrides" in (req.body || {})) {
    if (req.account?.roleKey !== "admin") { res.status(403).json({ error: "Only an Administrator may change account capability overrides." }); return; }
    nextCapabilityOverrides = sanitizeCapabilityOverrides(req.body.capabilityOverrides);
    if (!nextCapabilityOverrides) { res.status(400).json({ error: "Capability overrides must contain exact, unique allow and deny arrays of known capability names." }); return; }
  }
  let nextRoleTemplateKey = null;
  if ("roleTemplateKey" in (req.body || {})) {
    nextRoleTemplateKey = String(req.body.roleTemplateKey || "").trim();
    if (!ROLE_TEMPLATE_BY_KEY[nextRoleTemplateKey]) { res.status(400).json({ error: "Unknown role template." }); return; }
    if (req.account?.roleKey !== "admin") { res.status(403).json({ error: "Only an Administrator may change a canonical role template." }); return; }
    const derivedRoleKey = TEMPLATE_LEGACY_ROLE[nextRoleTemplateKey];
    const err = roleGrantError(req.account, derivedRoleKey, a.roleKey);
    if (err) { res.status(403).json({ error: err }); return; }
    // The template writes roleKey too, so it answers to the same last-administrator guard as the roleKey
    // branch above. Without this, {roleTemplateKey:"company_ceo"} on the only Administrator left the firm
    // with no Administrator and no way back through the API (re-promotion is admin-only) — and with
    // Settings Administrator-only, nobody at all could reach Settings.
    if (wouldRemoveLastAdmin(a, derivedRoleKey)) { res.status(400).json({ error: "Can't demote the last administrator account." }); return; }
    nextRoleKey = derivedRoleKey;
  }
  let nextCompanyId = null;
  if ("companyId" in (req.body || {})) {
    nextCompanyId = Number(req.body.companyId);
    if (!Number.isSafeInteger(nextCompanyId) || nextCompanyId <= 0) { res.status(400).json({ error: "Exactly one valid company is required." }); return; }
    if (req.account?.roleKey !== "admin" && (!sameCompany(req.account, a.companyId) || !sameCompany(req.account, nextCompanyId))) {
      res.status(403).json({ error: "You can only manage accounts in your own company." }); return;
    }
  }
  // T1.3: verify a provided clientId HERE, among the other validations, so a rejected request leaves
  // the live `a` object untouched (this handler validates-before-mutates on purpose). null clears.
  let nextClientId = null; let clientIdProvided = false;
  if ("clientId" in (req.body || {})) {
    const clientCheck = await verifyClientCompanyId(req.body.clientId);
    if (!clientCheck.ok) { res.status(400).json({ error: clientCheck.reason }); return; }
    nextClientId = clientCheck.value; clientIdProvided = true;
  }
  // A ROUTE THAT MUTATES AN AUTHORITY INPUT EMITS A RECORD NAMING THE INPUT, ITS PRIOR VALUE AND ITS
  // NEW ONE (AUD-R6-N-7). This route rewrote roleKey, capabilities, allowedPages, clientId and
  // portalCategories and wrote NOTHING to the ledger — measured: PUT /accounts/2 {"portalCategories":[]}
  // returned 200, the store went from ["collection"] to [], and the audit-log delta was zero entries.
  // portalCategories is an authority input, not a preference: portalCategoriesFor() gates
  // callerMayAccessTask, which is the client write gate via actorTaskWriteDenial. It was named in no
  // disclosure list. The prior values are captured HERE, before the assignments below, for the same
  // reason the milestone and approval records are: a record composed after the write can only report
  // the caller's own input.
  const priorAuthority = {
    roleKey: a.roleKey ?? null,
    capabilities: Array.isArray(a.capabilities) ? [...a.capabilities] : null,
    allowedPages: Array.isArray(a.allowedPages) ? [...a.allowedPages] : null,
    clientId: a.clientId ?? null,
    portalCategories: Array.isArray(a.portalCategories) ? [...a.portalCategories] : null,
    companyId: a.companyId ?? null,
    roleTemplateKey: accountRoleTemplateKey(a),
    capabilityOverrides: a.capabilityOverrides ? JSON.parse(JSON.stringify(a.capabilityOverrides)) : { allow: [], deny: [] },
    position: a.position ?? a.role ?? "",
    positionKey: a.positionKey ?? null,
  };
  const priorAccount = JSON.parse(JSON.stringify(a));
  // 1833 — THE LAST-ADMINISTRATOR GUARD IS DECIDED IN THE SAME STEP AS THE WRITE. The checks above answer early, but
  // `await verifyClientCompanyId` sits between them and this block, so two concurrent demotions of the last two
  // Administrators (each by the other) both passed them and both wrote: no Administrator left. From this line to the
  // roleKey assignment below nothing awaits, so no other request can run between this read and that write.
  if (nextRoleKey && wouldRemoveLastAdmin(a, nextRoleKey)) { res.status(400).json({ error: "Can't demote the last administrator account." }); return; }
  // WHEN THE NAME LAST CHANGED. The audit log and the notification tray fall back to matching a display
  // name for rows written before those records carried an account id, and a display name is writable
  // here by any manageMembers holder. The stamp bounds that fallback to entries older than the change,
  // so taking somebody's name reaches none of their history. Stamped on the change only: an account
  // that has never been renamed has no stamp and keeps all of its own legacy rows.
  if (typeof req.body?.name === "string") {
    const nextName = req.body.name.trim() || a.name;
    if (nextName !== a.name) a.nameChangedAt = new Date().toISOString();
    a.name = nextName;
  }
  if (typeof req.body?.role === "string") a.role = req.body.role.trim() || a.role;
  if (nextRoleKey) a.roleKey = nextRoleKey;
  if (nextCapabilities) a.capabilities = nextCapabilities;
  if (nextCapabilityOverrides) a.capabilityOverrides = nextCapabilityOverrides;
  if (nextRoleTemplateKey) a.roleTemplateKey = nextRoleTemplateKey;
  if (nextCompanyId) a.companyId = nextCompanyId;
  if (typeof req.body?.position === "string" && req.body.position.trim()) a.position = req.body.position.trim();
  if (Array.isArray(req.body?.allowedPages)) a.allowedPages = req.body.allowedPages.map(String);
  if (clientIdProvided) {
    // R-8c: through the binder, not a direct property write. null still clears and fails closed.
    const bound = await bindClientCompany(a, req.body.clientId);
    // 1833: a refused bind puts the account back as it was. It used to answer 400 and leave this request's name,
    // role and capability changes on the live object (unsaved), where the last-Administrator count saw them.
    if (!bound.ok) { Object.keys(a).forEach((key) => delete a[key]); Object.assign(a, priorAccount); res.status(400).json({ error: bound.reason }); return; }
  }
  // T1.5 — the same invariant the invite route enforces: a non-client holds no categories, even when the
  // field is OMITTED (a PUT can demote without mentioning it). `a.roleKey` is already the post-edit role
  // on this line, so a demotion in this very request clears the grant with the role.
  if (a.roleKey !== "client") a.portalCategories = null;
  else if ("portalCategories" in (req.body || {})) a.portalCategories = sanitizePortalCategories(req.body.portalCategories);
  // Role split: the title, company or template may have changed, so the position follows them.
  a.positionKey = positionKeyForAccount(a);
  // A full restore: Object.assign alone cannot remove a field the edit added (positionKey on a first edit).
  if (!saveAccounts()) { Object.keys(a).forEach((key) => delete a[key]); Object.assign(a, priorAccount); res.status(500).json({ error: "Account changes could not be saved." }); return; }
  const nextAuthority = {
    roleKey: a.roleKey ?? null,
    capabilities: Array.isArray(a.capabilities) ? [...a.capabilities] : null,
    allowedPages: Array.isArray(a.allowedPages) ? [...a.allowedPages] : null,
    clientId: a.clientId ?? null,
    portalCategories: Array.isArray(a.portalCategories) ? [...a.portalCategories] : null,
    companyId: a.companyId ?? null,
    roleTemplateKey: accountRoleTemplateKey(a),
    capabilityOverrides: a.capabilityOverrides ? JSON.parse(JSON.stringify(a.capabilityOverrides)) : { allow: [], deny: [] },
    position: a.position ?? a.role ?? "",
    positionKey: a.positionKey ?? null,
  };
  // Only the fields that actually changed, each with BOTH values — a record naming only the new set
  // cannot answer what was taken away, which is the question a reviewer of an access change asks.
  const changed = {};
  for (const k of Object.keys(nextAuthority)) {
    if (JSON.stringify(priorAuthority[k]) !== JSON.stringify(nextAuthority[k])) changed[k] = { from: priorAuthority[k], to: nextAuthority[k] };
  }
  if (Object.keys(changed).length) {
    const audit = appendAudit(req, "security", `changed account access for account #${a.id}: ${Object.keys(changed).join(", ")}`, { accountAuthorityChange: { accountId: a.id, ...changed } });
    if (!audit.durable) {
      retractAudit(audit); Object.keys(a).forEach((key) => delete a[key]); Object.assign(a, priorAccount); saveAccounts();
      res.status(500).json({ error: "Account changes were rolled back because the audit record could not be saved." }); return;
    }
    await destroyAccountSessions(a.id);
  }
  res.json({ source: "server", account: await publicAccount(a) });
});
// Admin-side password reset. There is no SMTP, so self-service "forgot password" does not exist yet;
// this exists so an admin can unblock a locked-out user. It generates a password, stores ONLY its
// scrypt hash, and returns the plaintext EXACTLY ONCE for out-of-band handoff. The plaintext is never
// written to the account, the audit log or the console — it is unrecoverable after this response, so a
// second reset is the only "resend".
//
// THE GUARANTEE IS THE CHECKS BELOW, evaluated in this handler. The central matcher is an outer layer
// only: an audit showed a trailing-slash path routing here while that matcher failed to match, and the
// inner check was the one thing that held. Issuing someone's credential is an impersonation vector, so
// the gate is hierarchical rather than a single role string:
//   (1) do you hold resetPassword AT ALL — inherent for admin ONLY, otherwise granted per role or per
//       user. Note this does NOT go through accountCan, which would hand ceo the capability for free.
//   (2) is the target STRICTLY BELOW your own rank.
// (1) runs BEFORE the lookup so a caller without the capability cannot probe which account ids exist;
// (2) runs after, since it needs the target's position. Peers are never below each other, so nobody
// resets a peer — including admin→admin and self→self. Widening this to "leadership may reset" was a
// conscious decision by the operator, bounded by rank; it is no longer one role string, but it is also
// no longer unbounded. Client-role callers are additionally blocked by CLIENT_ALLOWED_ROUTES
// (default-deny, fails CLOSED on path variants, unlike the admin matcher which failed OPEN until fixed).
async function issueAdminPasswordReset(req, res) {
  if (!hasCapability(req.account, "resetPassword")) { res.status(403).json({ error: RESET_ERROR }); return; }
  const a = accounts.find((x) => x.id === Number(req.params.id));
  if (!a) { res.status(404).json({ error: "Account not found." }); return; }
  if (memberOutsideCompany(req.account, a)) { res.status(403).json({ error: MEMBER_COMPANY_ERROR }); return; } // 1841
  const reachError = capabilityReachError(req.account, a, "resetPassword", "reset passwords");
  if (reachError) { res.status(403).json({ error: reachError }); return; }
  if (a.status !== "active") { res.status(400).json({ error: "This account has not completed signup — send an invitation instead." }); return; }
  const priorReset = { passwordResetTokenHash: a.passwordResetTokenHash, passwordResetAction: a.passwordResetAction, passwordResetIssuedAt: a.passwordResetIssuedAt, passwordResetExpiresAt: a.passwordResetExpiresAt };
  const token = issuePasswordReset(a);
  if (!saveAccounts()) { Object.assign(a, priorReset); res.status(500).json({ error: "Could not save the reset request." }); return; }
  const resetLink = passwordResetLink(req, token);
  const delivery = await sendPasswordResetEmail(a, resetLink);
  appendAudit(req, "security", `generated a password reset link for ${a.name} (${a.email})`);
  res.json({ source: "server", ok: true, resetLink, emailed: delivery.emailed, emailReason: delivery.emailed ? null : delivery.reason });
}
app.post("/integrations/odoo/accounts/:id/reset-password-link", issueAdminPasswordReset);
// Compatibility route: same link-only behavior, never a generated password.
app.post("/integrations/odoo/accounts/:id/reset-password", issueAdminPasswordReset);

// 1880 — THE RESET LIMITER IS KEYED ON AN ADDRESS THE CALLER CANNOT CHOOSE. It keyed on req.ip, which under
// `trust proxy` 1 is the rightmost X-Forwarded-For entry; a caller that reaches the server with no proxy in front
// writes that entry itself, so a new made-up header per request bought a fresh limit every time. The key is now the
// address the outermost TRUSTED proxy saw. RESET_LIMIT_TRUSTED_PROXIES=0 (the default) keys on the socket peer, which
// nobody can type; N keys on the Nth X-Forwarded-For entry from the right (each trusted proxy appends the address it
// saw), or on the socket peer when fewer entries arrived. Until N is set to the confirmed production proxy chain
// (Parked sheet), every caller behind the proxy shares one bucket: the strict direction. `trust proxy` itself stays 1
// (it also decides req.secure behind the TLS proxy); only this limiter's key changes.
const RESET_LIMIT_TRUSTED_PROXIES = (() => {
  const raw = process.env.RESET_LIMIT_TRUSTED_PROXIES;
  const n = raw === undefined || raw === "" ? 0 : Number(raw);
  if (Number.isSafeInteger(n) && n >= 0 && n <= 10) return n;
  console.error(`[reset-limit] RESET_LIMIT_TRUSTED_PROXIES must be a whole number 0-10; using 0 (the socket peer).`);
  return 0;
})();
function resetLimiterAddress(req) {
  const peer = String(req.socket?.remoteAddress || "unknown");
  if (!RESET_LIMIT_TRUSTED_PROXIES) return peer;
  const chain = String(req.headers["x-forwarded-for"] || "").split(",").map((entry) => entry.trim()).filter(Boolean);
  return chain.length >= RESET_LIMIT_TRUSTED_PROXIES ? chain[chain.length - RESET_LIMIT_TRUSTED_PROXIES] : peer;
}
console.log(`[reset-limit] keyed on ${RESET_LIMIT_TRUSTED_PROXIES ? `the X-Forwarded-For entry ${RESET_LIMIT_TRUSTED_PROXIES} from the right (trusted proxies: ${RESET_LIMIT_TRUSTED_PROXIES})` : "the socket peer (trusted proxies: 0)"}`);
const passwordResetRequestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: true,
  keyGenerator: (req) => ipKeyGenerator(resetLimiterAddress(req)) });
const PASSWORD_RESET_GENERIC = "If an account matches that email, a password reset link has been sent.";
app.post("/integrations/odoo/password-reset/request", passwordResetRequestLimiter, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const a = accounts.find((x) => x.email === email && x.status === "active");
  if (a) {
    const priorReset = { passwordResetTokenHash: a.passwordResetTokenHash, passwordResetAction: a.passwordResetAction, passwordResetIssuedAt: a.passwordResetIssuedAt, passwordResetExpiresAt: a.passwordResetExpiresAt };
    const token = issuePasswordReset(a);
    if (saveAccounts()) {
      const link = passwordResetLink(req, token);
      await sendPasswordResetEmail(a, link);
    } else {
      Object.assign(a, priorReset);
    }
  }
  // 1852: an unauthenticated route passes NO request to the audit writer, so the actor is "System". Given `req`, the
  // writer falls back to body fields (actorName, approverName, submittedBy, invitedBy) and an x-actor-name header when
  // there is no session, which let any caller write a name of their choosing into the security ledger.
  appendAudit(null, "security", "password reset requested");
  res.json({ source: "server", message: PASSWORD_RESET_GENERIC });
});
app.get("/integrations/odoo/password-reset/:token", (req, res) => {
  const a = accounts.find((x) => x.passwordResetTokenHash === hashResetToken(req.params.token) && x.passwordResetAction === PASSWORD_RESET_ACTION);
  if (!a || a.status === "disabled" || Date.parse(a.passwordResetExpiresAt || "") <= Date.now()) { res.status(400).json({ error: "This password reset link is invalid or expired." }); return; }
  res.json({ source: "server", valid: true });
});
app.post("/integrations/odoo/password-reset/complete", async (req, res) => {
  const token = String(req.body?.token || "");
  const a = accounts.find((x) => x.passwordResetTokenHash === hashResetToken(token) && x.passwordResetAction === PASSWORD_RESET_ACTION);
  if (!a || a.status === "disabled" || Date.parse(a.passwordResetExpiresAt || "") <= Date.now()) { res.status(400).json({ error: "This password reset link is invalid or expired." }); return; }
  const password = String(req.body?.password || "");
  const prior = { passwordHash: a.passwordHash, passwordResetTokenHash: a.passwordResetTokenHash, passwordResetAction: a.passwordResetAction, passwordResetIssuedAt: a.passwordResetIssuedAt, passwordResetExpiresAt: a.passwordResetExpiresAt };
  const passwordError = setAccountPassword(a, password, String(req.body?.confirmation || ""));
  if (passwordError) { res.status(400).json({ error: passwordError }); return; }
  a.passwordResetTokenHash = null; a.passwordResetAction = null; a.passwordResetIssuedAt = null; a.passwordResetExpiresAt = null;
  if (!saveAccounts()) { Object.assign(a, prior); res.status(500).json({ error: "Could not save the password change." }); return; }
  const endedSessions = await destroyAccountSessions(a.id);
  appendAudit(null, "security", `completed a password reset for ${a.name} (${a.email})`); // 1852: actor "System", as above
  res.json({ source: "server", ok: true, endedSessions });
});
// Task 5: remove a dashboard account (Org & Teams). Guardrails: the manageMembers capability, only
// members strictly below your own rank, no self-delete, keep ≥1 admin.
app.delete("/integrations/odoo/accounts/:id", async (req, res) => {
  if (!accountCan(req.account, "manageMembers")) { res.status(403).json({ error: MEMBER_MGMT_ERROR }); return; }
  const id = Number(req.params.id);
  const a = accounts.find((x) => x.id === id);
  if (!a) { res.json({ source: "server", ok: true, id }); return; } // already gone — idempotent
  if (req.account && Number(req.account.id) === id) { res.status(400).json({ error: "You can't remove your own account." }); return; }
  // 1841: company before rank, so a member of the other company is refused whatever its rank.
  if (memberOutsideCompany(req.account, a)) { res.status(403).json({ error: MEMBER_COMPANY_ERROR }); return; }
  // Role split: a DISABLED account waits for the Administrator. Removing it and inviting the person again would
  // re-enable it through a door every member manager holds, and the operator's dormant account is to be
  // disabled, not deleted.
  if (a.status === "disabled" && !isExactAdministrator(req.account)) {
    res.status(409).json({ error: "This account is disabled. Only the Administrator can remove or re-enable it.", code: "ACCOUNT_DISABLED" }); return;
  }
  // Rank bound. The hardcoded list this replaces let a coo delete the ceo, and admitted odoo_admin,
  // which the UI gate never showed — the seventh disagreeing authority. Deleting a peer or a superior
  // destroys an authority above your own, so it obeys the same strictly-below rule as everything else.
  // Admin is exempt here, UNLIKE reset-password: deletion is destructive but not an impersonation
  // vector, the last-admin guard below already bounds the dangerous case, and an admin must retain a
  // way to remove a stale or rogue peer admin account. Issuing a credential has no such justification,
  // so that one stays uniformly strictly-below with no admin exception.
  if (req.account?.roleKey !== "admin" && !isStrictlyBelow(req.account, a)) {
    res.status(403).json({ error: "You can only remove members below your own level." }); return;
  }
  // 1833: read and act in one step: nothing awaits between this count and the removal below, so two concurrent
  // removals cannot both pass it (the first one's removal is already in `accounts` when the second counts).
  const isActiveAdmin = (x) => x.roleKey === "admin" && x.status === "active";
  if (isActiveAdmin(a) && accounts.filter(isActiveAdmin).length <= 1) { res.status(400).json({ error: "Can't remove the last administrator account." }); return; }
  const priorAccounts = accounts.map((row) => JSON.parse(JSON.stringify(row)));
  const priorAudit = { entries: auditLog.map((row) => ({ ...row })), seq: auditSeq };
  const snapshots = workspaceSnapshots([ACCOUNTS_PATH, AUDIT_LOG_PATH]);
  accounts = accounts.filter((x) => x.id !== id);
  if (!saveAccounts()) { accounts = priorAccounts; res.status(500).json({ error: "The account could not be removed." }); return; }
  const audit = appendAudit(req, "account", `removed account #${id}`, { accountId: id, companyId: a.companyId || null });
  if (!audit.durable) {
    restoreWorkspaceSnapshots(snapshots); accounts = priorAccounts; auditLog = priorAudit.entries; auditSeq = priorAudit.seq;
    res.status(500).json({ error: "The account removal was rolled back because its audit record could not be saved." }); return;
  }
  await destroyAccountSessions(id);
  res.json({ source: "server", ok: true, id });
});
// Employee workspace: private personal To-Do and auditable support tickets.
const workspaceWriteLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: "Too many workspace changes. Please try again shortly." } });
app.get("/integrations/odoo/personal-tasks", (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const mine = personalTasks.filter((t) => Number(t.ownerAccountId) === workspaceAccountId(req))
    .filter((t) => !req.query.status || t.status === req.query.status)
    .filter((t) => !req.query.priority || t.priority === req.query.priority)
    .filter((t) => req.query.dueDate !== "overdue" || (t.status !== "completed" && t.dueDate && t.dueDate < today));
  res.json({ source: "server", tasks: mine });
});
app.post("/integrations/odoo/personal-tasks", workspaceWriteLimiter, (req, res) => {
  const title = validWorkspaceText(req.body?.title, 200);
  if (!title) { res.status(400).json({ error: "A task title is required." }); return; }
  const status = String(req.body?.status || "open"); const priority = String(req.body?.priority || "medium");
  const dueDate = validDueDate(req.body?.dueDate);
  if (!TASK_STATUSES.has(status) || !PRIORITIES.has(priority) || dueDate === undefined) { res.status(400).json({ error: "Task status, priority, or due date is invalid." }); return; }
  const now = new Date().toISOString();
  const task = { id: ++personalTaskSeq, ownerAccountId: workspaceAccountId(req), title, description: validWorkspaceText(req.body?.description), status, priority, dueDate, createdAt: now, completedAt: status === "completed" ? now : null };
  const previousTasks = personalTasks.map((item) => ({ ...item })); const previousSeq = personalTaskSeq; const snapshots = workspaceSnapshots([PERSONAL_TASKS_PATH, AUDIT_LOG_PATH]);
  personalTasks.push(task); if (!writeStoreFile(PERSONAL_TASKS_PATH, personalTasks)) { personalTasks = previousTasks; personalTaskSeq = previousSeq; res.status(500).json({ error: "Unable to save the task." }); return; }
  if (!workspaceAuditOrRollback(req, `created personal task #${task.id}`, { taskId: task.id, action: "create" }, snapshots, () => { personalTasks = previousTasks; personalTaskSeq = previousSeq; })) { res.status(500).json({ error: "Unable to save the task audit entry." }); return; }
  res.status(201).json({ task });
});
app.patch("/integrations/odoo/personal-tasks/:id", workspaceWriteLimiter, (req, res) => {
  const task = personalTasks.find((t) => Number(t.id) === Number(req.params.id) && Number(t.ownerAccountId) === workspaceAccountId(req));
  if (!task) { res.status(404).json({ error: "Personal task not found." }); return; }
  const next = { ...task };
  for (const key of ["title", "description"]) if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) next[key] = validWorkspaceText(req.body[key], key === "title" ? 200 : WORKSPACE_TEXT_MAX);
  if (Object.prototype.hasOwnProperty.call(req.body || {}, "status")) next.status = String(req.body.status);
  if (Object.prototype.hasOwnProperty.call(req.body || {}, "priority")) next.priority = String(req.body.priority);
  if (Object.prototype.hasOwnProperty.call(req.body || {}, "dueDate")) next.dueDate = validDueDate(req.body.dueDate);
  if (!next.title || !TASK_STATUSES.has(next.status) || !PRIORITIES.has(next.priority) || next.dueDate === undefined) { res.status(400).json({ error: "Task status, priority, or due date is invalid." }); return; }
  next.completedAt = next.status === "completed" ? (task.completedAt || new Date().toISOString()) : null;
  const previous = { ...task }; const previousTasks = personalTasks.map((item) => ({ ...item })); const snapshots = workspaceSnapshots([PERSONAL_TASKS_PATH, AUDIT_LOG_PATH]); Object.assign(task, next);
  if (!writeStoreFile(PERSONAL_TASKS_PATH, personalTasks)) { Object.assign(task, previous); res.status(500).json({ error: "Unable to save the task." }); return; }
  if (!workspaceAuditOrRollback(req, `updated personal task #${task.id}`, { taskId: task.id, action: "update" }, snapshots, () => { personalTasks = previousTasks; })) { res.status(500).json({ error: "Unable to save the task audit entry." }); return; }
  res.json({ task });
});
app.delete("/integrations/odoo/personal-tasks/:id", workspaceWriteLimiter, (req, res) => {
  const index = personalTasks.findIndex((t) => Number(t.id) === Number(req.params.id) && Number(t.ownerAccountId) === workspaceAccountId(req));
  if (index < 0) { res.status(404).json({ error: "Personal task not found." }); return; }
  const previousTasks = personalTasks.map((item) => ({ ...item })); const snapshots = workspaceSnapshots([PERSONAL_TASKS_PATH, AUDIT_LOG_PATH]); const [removed] = personalTasks.splice(index, 1);
  if (!writeStoreFile(PERSONAL_TASKS_PATH, personalTasks)) { personalTasks = previousTasks; res.status(500).json({ error: "Unable to delete the task." }); return; }
  if (!workspaceAuditOrRollback(req, `deleted personal task #${removed.id}`, { taskId: removed.id, action: "delete" }, snapshots, () => { personalTasks = previousTasks; })) { res.status(500).json({ error: "Unable to save the task audit entry." }); return; }
  res.json({ ok: true, id: removed.id });
});

app.get("/integrations/odoo/support/recipients", (req, res) => {
  res.json({ source: "server", recipients: accounts.filter((a) => a.status === "active" && a.roleKey !== "client"
    && Number(a.id) !== workspaceAccountId(req) && sameCompany(a, req.account?.companyId))
    .map((a) => ({ id: a.id, name: a.name, role: a.role, roleKey: a.roleKey })) });
});
const ticketCreationLimiter = rateLimit({ windowMs: 60 * 1000, max: process.env.WORKSPACE_TEST_MODE === "1" ? 100 : 10, standardHeaders: true, legacyHeaders: false, message: { error: "Too many ticket submissions. Please try again shortly." } });
app.get("/integrations/odoo/support/tickets", (req, res) => {
  const id = workspaceAccountId(req);
  // Received Tickets is intentionally recipient-only. Requester history remains available through
  // scope=created, while ticket detail still permits both participants to open a known ticket.
  const mine = supportTickets.filter((t) => req.query.scope === "created" ? Number(t.requesterAccountId) === id : Number(t.recipientAccountId) === id);
  res.json({ source: "server", tickets: mine.map((t) => ticketView(t, req)) });
});
app.post("/integrations/odoo/support/tickets", ticketCreationLimiter, (req, res) => {
  const idempotencyKey = validWorkspaceText(req.body?.idempotencyKey, 120);
  if (!idempotencyKey) { res.status(400).json({ error: "An idempotency key is required." }); return; }
  const recipient = authorizedWorkspaceRecipient(req.body?.recipientAccountId, workspaceAccountId(req));
  const subject = validWorkspaceText(req.body?.subject, 200); const message = validWorkspaceText(req.body?.message);
  const priority = String(req.body?.priority || "medium"); const dueDate = validDueDate(req.body?.dueDate);
  if (!recipient || !subject || !message || !PRIORITIES.has(priority) || dueDate === undefined) { res.status(400).json({ error: "Recipient, subject, message, priority, and due date must be valid." }); return; }
  const parsedFile = parseSupportFile(req.body?.attachment); if (parsedFile.error) { res.status(400).json({ error: parsedFile.error }); return; }
  const requestFingerprint = crypto.createHash("sha256").update(JSON.stringify({ recipientAccountId: Number(recipient.id), subject, message, priority, dueDate, attachment: parsedFile.value ? { fileName: parsedFile.value.fileName, mimeType: parsedFile.value.mimeType, data: parsedFile.value.data.toString("base64") } : null })).digest("hex");
  const priorTicket = supportTickets.find((t) => t.requesterAccountId === workspaceAccountId(req) && t.idempotencyKey === idempotencyKey);
  if (priorTicket) {
    if (priorTicket.requestFingerprint !== requestFingerprint) { res.status(409).json({ error: "This idempotency key was already used for a different ticket." }); return; }
    res.status(200).json({ ticket: ticketView(priorTicket, req, true), replay: true }); return;
  }
  const previousTickets = supportTickets.map((item) => ({ ...item })); const previousMessages = supportMessages.map((item) => ({ ...item })); const previousAttachments = supportAttachments.map((item) => ({ ...item })); const previousSeq = supportTicketSeq;
  const now = new Date().toISOString(); const ticketId = `SUP-${String(++supportTicketSeq).padStart(6, "0")}`;
  const ticket = { ticketId, idempotencyKey, requestFingerprint, requesterAccountId: workspaceAccountId(req), recipientAccountId: Number(recipient.id), subject, message, priority, dueDate, status: "open", createdAt: now, updatedAt: now };
  supportTickets.push(ticket); supportMessages.push({ id: `${ticketId}-1`, ticketId, authorAccountId: workspaceAccountId(req), body: message, createdAt: now });
  let attachmentPath = null;
  if (parsedFile.value) {
    const attachmentId = crypto.randomUUID(); const storageName = `${attachmentId}${parsedFile.value.ext}`;
    attachmentPath = path.join(SUPPORT_FILES_DIR, storageName);
    supportAttachments.push({ id: attachmentId, ticketId, fileName: parsedFile.value.fileName, mimeType: parsedFile.value.mimeType, size: parsedFile.value.data.length, storageName, uploadedByAccountId: workspaceAccountId(req), uploadedAt: now });
  }
  const snapshots = workspaceSnapshots([SUPPORT_TICKETS_PATH, SUPPORT_MESSAGES_PATH, SUPPORT_ATTACHMENTS_PATH, ...(attachmentPath ? [attachmentPath] : []), AUDIT_LOG_PATH]);
  const committed = atomicWorkspaceCommit({ tickets: supportTickets, messages: supportMessages, attachments: supportAttachments, fileWrites: parsedFile.value ? [{ point: "attachment-file", path: attachmentPath, bytes: parsedFile.value.data }] : [] });
  if (!committed) { supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; supportTicketSeq = previousSeq; res.status(500).json({ error: "Unable to save the support ticket." }); return; }
  if (!workspaceAuditOrRollback(req, `created support ticket ${ticketId}`, { ticketId, action: "create" }, snapshots, () => { supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; supportTicketSeq = previousSeq; })) { res.status(500).json({ error: "Unable to save the support ticket audit entry." }); return; }
  res.status(201).json({ ticket: ticketView(ticket, req, true) });
});
app.get("/integrations/odoo/support/tickets/:ticketId", (req, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId && ticketFor(t, req));
  if (!ticket) { res.status(404).json({ error: "Support ticket not found." }); return; }
  res.json({ ticket: ticketView(ticket, req, true) });
});
app.patch("/integrations/odoo/support/tickets/:ticketId", workspaceWriteLimiter, (req, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId && ticketFor(t, req)); if (!ticket) { res.status(404).json({ error: "Support ticket not found." }); return; }
  if (Number(ticket.recipientAccountId) !== workspaceAccountId(req) && !accountCan(req.account, "manageMembers")) { res.status(403).json({ error: "You are not authorized to change this ticket." }); return; }
  const next = { ...ticket }; const hasAssignment = Object.prototype.hasOwnProperty.call(req.body || {}, "recipientAccountId"); const hasDueDate = Object.prototype.hasOwnProperty.call(req.body || {}, "dueDate");
  if (!hasAssignment && !hasDueDate) { res.status(400).json({ error: "Nothing to update." }); return; }
  if (hasAssignment) { const recipient = authorizedWorkspaceRecipient(req.body.recipientAccountId, ticket.requesterAccountId); if (!recipient) { res.status(400).json({ error: "That recipient is not eligible." }); return; } next.recipientAccountId = Number(recipient.id); }
  if (hasDueDate) { const dueDate = validDueDate(req.body.dueDate); if (dueDate === undefined) { res.status(400).json({ error: "The due date is invalid." }); return; } next.dueDate = dueDate; }
  next.updatedAt = new Date().toISOString(); const previous = { ...ticket }; const previousTickets = supportTickets.map((item) => ({ ...item })); const previousMessages = supportMessages.map((item) => ({ ...item })); const previousAttachments = supportAttachments.map((item) => ({ ...item })); const previousAudit = { entries: auditLog.slice(), seq: auditSeq }; const snapshots = workspaceSnapshots([SUPPORT_TICKETS_PATH, SUPPORT_MESSAGES_PATH, SUPPORT_ATTACHMENTS_PATH, AUDIT_LOG_PATH]); Object.assign(ticket, next);
  if (!atomicWorkspaceCommit({ tickets: supportTickets, messages: supportMessages, attachments: supportAttachments })) { Object.assign(ticket, previous); res.status(500).json({ error: "Unable to save the ticket changes." }); return; }
  if (hasAssignment && !workspaceAuditOrRollback(req, `changed support ticket ${ticket.ticketId} assignment`, { ticketId: ticket.ticketId, fromRecipientAccountId: previous.recipientAccountId, toRecipientAccountId: ticket.recipientAccountId, action: "assignment" }, snapshots, () => { supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; }, previousAudit)) { res.status(500).json({ error: "Unable to save the ticket audit entry." }); return; }
  if (hasDueDate) {
    if (!workspaceAuditOrRollback(req, `changed support ticket ${ticket.ticketId} due date`, { ticketId: ticket.ticketId, fromDueDate: previous.dueDate, toDueDate: ticket.dueDate, action: "due-date" }, snapshots, () => { supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; }, previousAudit)) { res.status(500).json({ error: "Unable to save the ticket audit entry." }); return; }
  }
  res.json({ ticket: ticketView(ticket, req, true) });
});
app.delete("/integrations/odoo/support/tickets/:ticketId", workspaceWriteLimiter, (req, res) => {
  const index = supportTickets.findIndex((item) => item.ticketId === req.params.ticketId && ticketFor(item, req));
  if (index < 0) { res.status(404).json({ error: "Support ticket not found." }); return; }
  const ticket = supportTickets[index];
  if (Number(ticket.requesterAccountId) !== workspaceAccountId(req) && !accountCan(req.account, "manageMembers")) { res.status(403).json({ error: "You are not authorized to delete this ticket." }); return; }
  const previousTickets = supportTickets.map((item) => ({ ...item })); const previousMessages = supportMessages.map((item) => ({ ...item })); const previousAttachments = supportAttachments.map((item) => ({ ...item }));
  const filePaths = previousAttachments.filter((item) => item.ticketId === ticket.ticketId).map((item) => path.join(SUPPORT_FILES_DIR, item.storageName));
  const snapshots = workspaceSnapshots([SUPPORT_TICKETS_PATH, SUPPORT_MESSAGES_PATH, SUPPORT_ATTACHMENTS_PATH, ...filePaths, AUDIT_LOG_PATH]);
  supportTickets.splice(index, 1); supportMessages = supportMessages.filter((item) => item.ticketId !== ticket.ticketId); supportAttachments = supportAttachments.filter((item) => item.ticketId !== ticket.ticketId);
  if (!atomicWorkspaceCommit({ tickets: supportTickets, messages: supportMessages, attachments: supportAttachments })) { supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; res.status(500).json({ error: "Unable to delete the support ticket." }); return; }
  try { for (const filePath of filePaths) if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (err) { try { restoreWorkspaceSnapshots(snapshots); } catch {} supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; res.status(500).json({ error: "Unable to delete the support ticket." }); return; }
  if (!workspaceAuditOrRollback(req, `deleted support ticket ${ticket.ticketId}`, { ticketId: ticket.ticketId, action: "delete" }, snapshots, () => { supportTickets = previousTickets; supportMessages = previousMessages; supportAttachments = previousAttachments; })) { res.status(500).json({ error: "Unable to save the ticket audit entry." }); return; }
  res.json({ ok: true, ticketId: ticket.ticketId });
});
app.patch("/integrations/odoo/support/tickets/:ticketId/status", workspaceWriteLimiter, (req, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId && ticketFor(t, req));
  if (!ticket) { res.status(404).json({ error: "Support ticket not found." }); return; }
  const status = String(req.body?.status || ""); if (!TICKET_STATUSES.has(status)) { res.status(400).json({ error: "Invalid ticket status." }); return; }
  const isRecipient = Number(ticket.recipientAccountId) === workspaceAccountId(req); const isRequester = Number(ticket.requesterAccountId) === workspaceAccountId(req);
  if (!isRecipient || !TICKET_TRANSITIONS[ticket.status]?.has(status)) { res.status(403).json({ error: "You are not allowed to make that status change." }); return; }
  const previous = { status: ticket.status, updatedAt: ticket.updatedAt }; const previousTickets = supportTickets.map((item) => ({ ...item })); const snapshots = workspaceSnapshots([SUPPORT_TICKETS_PATH, AUDIT_LOG_PATH]); ticket.status = status; ticket.updatedAt = new Date().toISOString();
  if (!writeStoreFile(SUPPORT_TICKETS_PATH, supportTickets)) { Object.assign(ticket, previous); res.status(500).json({ error: "Unable to save the ticket status." }); return; }
  if (!workspaceAuditOrRollback(req, `changed support ticket ${ticket.ticketId} status`, { ticketId: ticket.ticketId, from: previous, to: status }, snapshots, () => { supportTickets = previousTickets; })) { res.status(500).json({ error: "Unable to save the ticket audit entry." }); return; }
  res.json({ ticket: ticketView(ticket, req, true) });
});
app.post("/integrations/odoo/support/tickets/:ticketId/messages", workspaceWriteLimiter, (req, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId && ticketFor(t, req)); if (!ticket) { res.status(404).json({ error: "Support ticket not found." }); return; }
  const body = validWorkspaceText(req.body?.body); if (!body) { res.status(400).json({ error: "A message is required." }); return; }
  const msg = { id: `${ticket.ticketId}-${supportMessages.length + 1}`, ticketId: ticket.ticketId, authorAccountId: workspaceAccountId(req), body, createdAt: new Date().toISOString() }; const previousUpdatedAt = ticket.updatedAt; const previousMessages = supportMessages.map((item) => ({ ...item })); const previousTickets = supportTickets.map((item) => ({ ...item })); const snapshots = workspaceSnapshots([SUPPORT_MESSAGES_PATH, SUPPORT_TICKETS_PATH, AUDIT_LOG_PATH]); supportMessages.push(msg); ticket.updatedAt = msg.createdAt;
  if (!atomicWorkspaceCommit({ tickets: supportTickets, messages: supportMessages, attachments: supportAttachments })) { supportMessages = previousMessages; supportTickets = previousTickets; res.status(500).json({ error: "Unable to save the message." }); return; }
  if (!workspaceAuditOrRollback(req, `added message to support ticket ${ticket.ticketId}`, { ticketId: ticket.ticketId, action: "message" }, snapshots, () => { supportMessages = previousMessages; supportTickets = previousTickets; })) { res.status(500).json({ error: "Unable to save the message audit entry." }); return; }
  res.status(201).json({ message: msg });
});
app.post("/integrations/odoo/support/tickets/:ticketId/attachments", ticketCreationLimiter, (req, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId && ticketFor(t, req)); if (!ticket) { res.status(404).json({ error: "Support ticket not found." }); return; }
  const parsedFile = parseSupportFile(req.body?.attachment); if (parsedFile.error || !parsedFile.value) { res.status(400).json({ error: parsedFile.error || "An attachment is required." }); return; }
  const now = new Date().toISOString(); const attachmentId = crypto.randomUUID();
  const storageName = `${attachmentId}${parsedFile.value.ext}`; const attachmentPath = path.join(SUPPORT_FILES_DIR, storageName); const previousAttachments = supportAttachments.map((item) => ({ ...item })); const previousTickets = supportTickets.map((item) => ({ ...item })); const snapshots = workspaceSnapshots([SUPPORT_TICKETS_PATH, SUPPORT_MESSAGES_PATH, SUPPORT_ATTACHMENTS_PATH, attachmentPath, AUDIT_LOG_PATH]);
  const attachment = { id: attachmentId, ticketId: ticket.ticketId, fileName: parsedFile.value.fileName, mimeType: parsedFile.value.mimeType, size: parsedFile.value.data.length, storageName, uploadedByAccountId: workspaceAccountId(req), uploadedAt: now };
  const previousUpdatedAt = ticket.updatedAt; supportAttachments.push(attachment); ticket.updatedAt = now;
  if (!atomicWorkspaceCommit({ tickets: supportTickets, messages: supportMessages, attachments: supportAttachments, fileWrites: [{ point: "attachment-file", path: attachmentPath, bytes: parsedFile.value.data }] })) { supportAttachments = previousAttachments; supportTickets = previousTickets; res.status(500).json({ error: "Unable to save the attachment." }); return; }
  if (!workspaceAuditOrRollback(req, `uploaded attachment to support ticket ${ticket.ticketId}`, { ticketId: ticket.ticketId, attachmentId, action: "attachment" }, snapshots, () => { supportAttachments = previousAttachments; supportTickets = previousTickets; })) { res.status(500).json({ error: "Unable to save the attachment audit entry." }); return; }
  res.status(201).json({ attachment: { id: attachment.id, fileName: attachment.fileName, mimeType: attachment.mimeType, size: attachment.size } });
});
app.get("/integrations/odoo/support/tickets/:ticketId/attachments/:attachmentId", (req, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId && ticketFor(t, req)); const attachment = supportAttachments.find((a) => a.ticketId === req.params.ticketId && a.id === req.params.attachmentId);
  if (!ticket || !attachment) { res.status(404).json({ error: "Support attachment not found." }); return; }
  const filePath = path.join(SUPPORT_FILES_DIR, attachment.storageName); if (!filePath.startsWith(path.resolve(SUPPORT_FILES_DIR) + path.sep) || !fs.existsSync(filePath)) { res.status(404).json({ error: "Support attachment not found." }); return; }
  res.type(attachment.mimeType); res.sendFile(filePath);
});

// UID 1202 — retrieve an INVITED account's sign-up link.
//
// R-4 stopped returning the token from POST /invites, because /invites/:token/complete is
// unauthenticated by design and whoever holds the token can set that account's password: returning it
// on create let the inviter activate the account without ever seeing an inbox. That shape is NOT
// restored here. This is one issuing path instead — one place to bound, one place to record — and it
// still works after the dialog is closed, which retrieval-at-create never did.
//
// WHAT THIS COSTS, stated because SMTP is unavailable and the trade is real: an operator who can invite
// can also activate what they invited, so an account can be stood up without the named person ever
// touching it. That is an attribution weakness. It is not an ESCALATION, because the boundary below is
// the same one that governs inviting.
//
// THE BOUND IS roleGrantError, deliberately reused rather than re-stated. Retrieving a link is
// equivalent in power to having invited that person, so it answers to the identical rule: manageMembers,
// all-access positions admin-only, strictly-below on rank, and the capability-subset bound. Without it,
// a manageMembers holder could retrieve an INVITED ADMIN's link and activate it — inviting upward by the
// back door.
// Role split: switch an account OFF, or back ON. The Administrator only. Disabling deletes nothing: the row,
// its history and its position stay, but it cannot sign in or use a session, and any invite or reset link
// issued before is cleared. Enabling restores the status it had before it was disabled.
app.post("/integrations/odoo/accounts/:id/status", async (req, res) => {
  if (!isExactAdministrator(req.account)) { res.status(403).json({ error: "Only the Administrator can disable or enable an account.", code: "ADMINISTRATOR_ONLY" }); return; }
  const id = Number(req.params.id);
  const a = accounts.find((x) => x.id === id);
  if (!a) { res.status(404).json({ error: "Account not found." }); return; }
  const want = String(req.body?.status || "");
  if (want !== "active" && want !== "disabled") { res.status(400).json({ error: "The status must be active or disabled." }); return; }
  if (want === "disabled" && (a.roleKey === "admin" || a.id === req.account.id)) { res.status(400).json({ error: "The Administrator's own account cannot be disabled." }); return; }
  if (want === "disabled" && a.status === "disabled") { res.json({ source: "server", ok: true, unchanged: true, account: await publicAccount(a) }); return; }
  if (want === "active" && a.status !== "disabled") { res.status(400).json({ error: "Only a disabled account can be enabled." }); return; }
  const priorAccount = JSON.parse(JSON.stringify(a));
  // The only fields this route writes. A failed save restores exactly these, not the whole object: a whole-object
  // restore is a write path outside bindClientCompany as far as the clientId invariant can tell.
  const statusFields = ["status", "statusBeforeDisable", "disabledAt", "disabledReason", "enabledAt", "inviteToken", "inviteTokenHash",
    "inviteTokenAction", "inviteIssuedAt", "inviteExpiresAt", "passwordResetTokenHash", "passwordResetAction", "passwordResetIssuedAt", "passwordResetExpiresAt"];
  const now = new Date().toISOString();
  if (want === "disabled") {
    a.statusBeforeDisable = a.status ?? null;
    a.status = "disabled"; a.disabledAt = now;
    a.disabledReason = String(req.body?.reason || "").trim().slice(0, 200) || "disabled by the Administrator";
    for (const k of ["inviteToken", "inviteTokenHash", "inviteTokenAction", "inviteIssuedAt", "inviteExpiresAt",
      "passwordResetTokenHash", "passwordResetAction", "passwordResetIssuedAt", "passwordResetExpiresAt"]) if (k in a) a[k] = null;
  } else {
    // Back to what it was. An account that never set a password returns as invited (it needs a new link).
    a.status = a.statusBeforeDisable === "active" && a.passwordHash ? "active" : "invited";
    a.enabledAt = now;
  }
  if (!saveAccounts()) {
    for (const k of statusFields) { if (Object.prototype.hasOwnProperty.call(priorAccount, k)) a[k] = priorAccount[k]; else delete a[k]; }
    res.status(500).json({ error: "The account status could not be saved." }); return;
  }
  const endedSessions = want === "disabled" ? await destroyAccountSessions(a.id) : 0;
  appendAudit(req, "security", `${want === "disabled" ? "disabled" : "enabled"} account #${a.id} ${a.name} (${a.email})`,
    { accountId: a.id, statusBefore: priorAccount.status ?? null, statusAfter: a.status, endedSessions });
  res.json({ source: "server", ok: true, account: await publicAccount(a), endedSessions });
});
app.post("/integrations/odoo/accounts/:id/invite-link", async (req, res) => {
  const id = Number(req.params.id);
  const a = accounts.find((x) => x.id === id);
  if (!a) { res.status(404).json({ error: "Account not found." }); return; }
  if (accountCan(req.account, "manageMembers") && memberOutsideCompany(req.account, a)) { res.status(403).json({ error: MEMBER_COMPANY_ERROR }); return; } // 1841
  const grantError = roleGrantError(req.account, a.roleKey, a.roleKey);
  if (grantError) { res.status(403).json({ error: grantError }); return; }
  // Invited accounts only. An ACTIVE account's credentials change through the reset-password path,
  // which has its own capability and its own forensics; re-pointing this at one would be the
  // account-takeover shape R-4 closed.
  if (a.status === "disabled") {
    res.status(409).json({ error: "This account is disabled. The Administrator must enable it first.", code: "ACCOUNT_DISABLED" }); return;
  }
  if (a.status !== "invited") {
    res.status(400).json({ error: "That account is already active. Use Reset password to issue new credentials." });
    return;
  }
  const prior = captureInvitationState(a);
  const token = issueInvitationToken(a);
  if (!saveAccounts()) { restoreInvitationState(a, prior); res.status(500).json({ error: "The invitation link could not be issued." }); return; }
  const inviteLink = `${inviteBaseUrl(req)}/?invite=${encodeURIComponent(token)}`;
  // Names both parties and NOT the token: the ledger records that a credential was issued and to whom,
  // which is the auditable fact. The token itself is written to no log line and no ledger entry.
  const audit = appendAudit(req, "security", `issued the invite link for account #${a.id}`,
    { accountId: a.id, action: INVITE_ACTION, expiresAt: a.inviteExpiresAt });
  if (!audit.durable) {
    retractAudit(audit); restoreInvitationState(a, prior); saveAccounts();
    res.status(500).json({ error: "The invitation link was rolled back because its audit record could not be saved." }); return;
  }
  res.json({ source: "server", inviteLink });
});
const signinLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Please wait a few minutes and try again." } });
app.post("/integrations/odoo/signin", signinLimiter, (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const a = accounts.find((x) => x.email === email);
  if (!a || a.status !== "active" || !verifyPassword(password, a.passwordHash)) {
    res.status(401).json({ error: "Incorrect email or password." });
    return;
  }
  // Establish a real session (regenerate to prevent fixation).
  req.session.regenerate((err) => {
    if (err) { res.status(500).json({ error: "Could not start a session. Please try again." }); return; }
    req.session.accountId = a.id;
    req.session.save(async () => res.json({ source: "server", ok: true, account: await publicAccount(a) }));
  });
});
app.get("/integrations/odoo/me", async (req, res) => {
  const a = req.session?.accountId ? accounts.find((x) => x.id === req.session.accountId) : null;
  if (!a || a.status !== "active") { res.status(401).json({ error: "Not authenticated." }); return; }
  res.json({ source: "server", account: await publicAccount(a) });
});
app.post("/integrations/odoo/signout", (req, res) => {
  if (!req.session) { res.json({ ok: true }); return; }
  req.session.destroy(() => { res.clearCookie("kozman.sid"); res.json({ ok: true }); });
});

// ── Enterprise roles & positions registry (configurable privileges) ──
// Seeded to mirror the current hardcoded canAccessPage/canPerform so day-one behaviour is unchanged.
const ALL_PAGES = ["dashboard", "projects", "insights", "closings", "email", "todo", "support", "ai", "contacts", "portal", "org", "settings", "crm2"];
// ALL_ACTIONS is the FULL-ACCESS set — what admin and ceo are seeded with. `resetPassword` is
// deliberately NOT in it: it is off by default for everyone including ceo, and inherent only to admin
// (hasCapability special-cases that). Putting it here would seed it onto ceo via [...ALL_ACTIONS] and
// silently break the "only admin inherently" rule.
// `crmHandover` (new CRM, round 3) is left out for the same reason: the Managing Partner does not see the
// handover queue (Q45), and the UID 1537 repair would otherwise write it back onto the ceo row. Both names are
// CEO_WITHHELD_KEYS, the list the company_ceo template also leaves out; the Administrator still holds
// crmHandover through the administrator template.
// `manageClientContacts` (UID 1606a) — "may create, edit and delete the client contact directory".
// A NEW NAME RATHER THAN THE NEAREST FIT, which is what R-22 revised the vocabulary to make possible.
// The three /client-contacts routes are `res.partner` writes on the CLIENT directory, and no existing
// capability has the right holder set — measured against the role list the Contacts screen has always
// gated Edit/Delete on (`admin, ceo, coo, cfo, hr_head, operations, manager`):
//   assignEmployees  loses cfo, hr_head, operations      manageMembers  loses manager
//   addLead          loses cfo                           createEngagement loses cfo, operations
// Reusing any of them would close a path the screen currently offers — the eighth instance on this
// project of a gate closing a legitimate path. `manageMembers` is also semantically wrong: it governs
// who is on the FIRM's team, not the client's people.
const ALL_ACTIONS = CAPABILITY_KEYS.filter((key) => !CEO_WITHHELD_KEYS.includes(key));
// What a position may be GRANTED through the roles API — full access plus the off-by-default
// capabilities. sanitizeRolePayload filters against this, so resetPassword can be toggled onto a
// position while never being part of "everything".
const ASSIGNABLE_ACTIONS = [...CAPABILITY_KEYS];
const DEFAULT_ROLES = [
  { key: "admin", label: "Administrator", rank: 0, allowedPages: [...ALL_PAGES], actions: [...ALL_ACTIONS], reviewer: true, canAssign: true, locked: true, protected: true, isCustom: false },
  { key: "ceo", label: "CEO", rank: 1, allowedPages: [...ALL_PAGES], actions: [...ALL_ACTIONS], reviewer: true, canAssign: true, locked: true, protected: true, isCustom: false },
  // Ranks below are the operator's 5-tier hierarchy and MIRROR the ROLE_RANK code table. They are here
  // for display ordering only — every guard reads ROLE_RANK, never this field, because this one is
  // editable from Settings → Positions (see the comment on ROLE_RANK). Keep the two in step: the CFG-1
  // drift check compares them against DEFAULT_ROLES, not against ROLE_RANK.
  { key: "coo", label: "COO", rank: 1, allowedPages: ["dashboard", "projects", "insights", "email", "ai", "org", "settings"], actions: ["useEmailActions", "customizeKpis", "createEngagement", "assignEmployees", "approveTaskCompletion", "manageMembers", "manageClientContacts", "manageRoles", "runFirmWideJobs"], reviewer: true, canAssign: true, locked: false, protected: true, isCustom: false },
  { key: "cfo", label: "CFO", rank: 1, allowedPages: ["dashboard", "insights", "ai", "org", "settings"], actions: ["customizeKpis", "manageMembers", "manageClientContacts"], reviewer: true, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "hr_head", label: "Head of HR", rank: 1, allowedPages: ["dashboard", "projects", "insights", "email", "ai", "org", "settings"], actions: ["useEmailActions", "customizeKpis", "createEngagement", "approveTaskCompletion", "manageMembers", "manageClientContacts", "manageRoles", "runFirmWideJobs"], reviewer: true, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "manager", label: "Manager", rank: 2, allowedPages: ["dashboard", "projects", "insights", "email", "org"], actions: ["useEmailActions", "createEngagement", "assignEmployees", "completeOwnTask", "approveTaskCompletion", "manageClientContacts", "runFirmWideJobs"], reviewer: true, canAssign: true, locked: false, protected: true, isCustom: false },
  { key: "operations", label: "Operations", rank: 1, allowedPages: ["dashboard", "projects", "insights", "org"], actions: ["manageMembers", "manageClientContacts"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  // Senior associate — an employee-tier delivery role that additionally sees Closings. NOTE: "closings"
  // is NOT a grantable allowedPages key (it is absent from ALL_PAGES and canAccessPage intercepts the
  // page ahead of the role registry), so senior's Closings access lives in that hardcoded list in
  // src/lib/permissions.js — adding it here would be silently inert.
  { key: "senior", label: "Senior Associate", rank: 3, allowedPages: ["dashboard", "projects", "org"], actions: ["completeOwnTask"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "employee", label: "Employee", rank: 4, allowedPages: ["dashboard", "projects", "org"], actions: ["completeOwnTask"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "odoo_user", label: "Staff (ERP)", rank: 4, allowedPages: ["dashboard", "projects", "ai", "org"], actions: ["completeOwnTask"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "auditor", label: "Auditor", rank: 4, allowedPages: ["dashboard", "projects"], actions: [], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "hr", label: "HR", rank: 4, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "client", label: "Client", rank: 5, allowedPages: ["portal"], actions: [], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
];
const ROLES_PATH = path.join(DATA_DIR, "roles.json");
let roles = [];
try { if (fs.existsSync(ROLES_PATH)) roles = JSON.parse(fs.readFileSync(ROLES_PATH, "utf8")) || []; } catch (err) { console.error("Failed to load roles:", err.message); }
if (!Array.isArray(roles) || roles.length === 0) { roles = JSON.parse(JSON.stringify(DEFAULT_ROLES)); }
// Drop any corrupt (null / non-object) entries so a malformed roles.json cannot crash startup at the
// migrations/drift-check below (which dereference each element). Hardens the pre-existing migration too.
roles = roles.filter((r) => r && typeof r === "object");
// ── UID 1550 — THE SAME GUARD, ONE LEVEL DOWN: a malformed FIELD, not a malformed entry ──────────
//
// The filter above protects against a corrupt ELEMENT. It does not look inside one, so an entry whose
// `actions` is a string or an object reached `[...(r.actions || [])]` in the UID 1528 normaliser and
// threw `is not iterable` — a REGRESSION introduced with that normaliser and absent from the release
// before it. R-13's pre-listen exit made it loud rather than silent (exit 1, "cannot serve"), which is
// why it was not worse; it was still the one change that made the server less tolerant than main.
// Measured, not read: a bare string and an object both crash; `null` does not, because `|| []` absorbs
// it. And it matters more than it looks, because the UID 1528 normaliser WRITES this file every boot —
// a crash-on-malformed-read and a writer in the same file is a bad pair.
//
// THE CHOICE, STATED: NORMALISE — fail-closed, loud, and with the original preserved first.
//   · Not "refuse to boot". A single mistyped field in one position would take the whole ERP down.
//     R-13's pre-listen exit is for states that cannot be served at all (a missing session secret);
//     this one is recoverable and confined to the position that carries it.
//   · `[]` is the FAIL-CLOSED value for both fields — no capabilities, no pages. The blast radius is
//     exactly the malformed position, in the safe direction. (Checked rather than assumed: neither
//     field treats empty as "everything". `company_ids`, named in the brief, is NOT a role field at
//     all — it is an Odoo `res.users` field, so there is nothing to guard here.)
//   · The original file is BACKED UP before any writer runs (below), so normalising cannot turn a
//     recoverable typo into permanent capability loss — which is the real risk, given the writer.
//   · Refusing to WRITE was considered and rejected: it would also block `PUT /roles/:key`, locking the
//     operator out of repairing the store through the supported path.
const ROLE_ARRAY_FIELDS = ["actions", "allowedPages"];
const malformedRoleFields = [];
for (const r of roles) {
  for (const f of ROLE_ARRAY_FIELDS) {
    if (r[f] == null || Array.isArray(r[f])) continue;   // absent/null already handled by `|| []`
    malformedRoleFields.push(`${r.key ?? "<no key>"}.${f} (${typeof r[f]})`);
    r[f] = [];
  }
}
if (malformedRoleFields.length) {
  console.error(`[roles] UID 1550: ${malformedRoleFields.length} malformed array field(s) in roles.json — [${malformedRoleFields.join(", ")}] — each read as EMPTY (no capabilities / no pages) so the boot survives and the position grants nothing. Fix the file; the original is backed up below.`);
}
// Migration: give default approver roles the task-completion approval capability if a pre-existing
// roles.json predates this feature (only runs when the capability is entirely absent — won't override edits).
if (!roles.some((r) => Array.isArray(r.actions) && r.actions.includes("approveTaskCompletion"))) {
  const approvers = new Set(["ceo", "coo", "hr_head", "manager", "admin"]);
  roles.forEach((r) => { if (approvers.has(r.key) && Array.isArray(r.actions) && !r.actions.includes("approveTaskCompletion")) r.actions.push("approveTaskCompletion"); });
}
// One-time role migrations (CFG-1): some out-of-date roles.json files need a code-driven forward-fill —
// e.g. Managers gaining the Lost Clients page ("lost", which DEFAULT_ROLES grants). A presence check
// CANNOT distinguish "this file predates the change" from "an admin deliberately removed it", so a
// presence-based fill would re-apply every restart and silently revert a supported admin edit. Instead,
// applied migrations are recorded in a ledger and run EXACTLY ONCE per DATA_DIR: the fill patches an
// out-of-date file (and fresh seeds) once, then a later admin removal STICKS (managers-see-lost is a
// default, not an immutable policy). The ledger lives alongside the other DATA_DIR stores.
const ROLE_MIGRATIONS_PATH = path.join(DATA_DIR, "role-migrations.json");
let appliedRoleMigrations = [];
try { if (fs.existsSync(ROLE_MIGRATIONS_PATH)) appliedRoleMigrations = JSON.parse(fs.readFileSync(ROLE_MIGRATIONS_PATH, "utf8")); } catch (err) { console.error("Failed to load role migrations:", err.message); }
if (!Array.isArray(appliedRoleMigrations)) appliedRoleMigrations = [];
function saveRoleMigrations() {
  try { writeStoreFile(ROLE_MIGRATIONS_PATH, appliedRoleMigrations, { trailingNewline: true }); }
  catch (err) { console.error("Failed to record role migrations:", err.message); }
}
// Generalised one-shot runner sharing the same ledger: persist the STORE before recording the marker,
// so a crash between the two re-runs the idempotent migration rather than skipping it.
// T1.2-B: a timestamped copy of a store file, taken BEFORE a migration that deletes or rewrites it.
// Returns {ok, path, reason}. ok:false means the copy could not be made and the caller MUST NOT
// proceed — the stored-clientName strip was unrecoverable precisely because it deleted in place with
// no copy. A missing source file is ok:true with a null path: there is nothing to lose on a fresh store.
// Backups live in a SUBDIRECTORY, never beside the store. The empty-DATA_DIR guard above decides
// "already populated" with readdirSync(DATA_DIR).some(f => f.endsWith(".json")), so a backup written
// next to the store would be counted as a store: a DATA_DIR holding only backups would read as
// populated, silently starting from in-code defaults instead of ABORTING as that guard intends.
// A recovery artifact must never disarm the guard that protects the thing it exists to recover.
const BACKUP_DIR = path.join(DATA_DIR, "backups");
function backupStoreFile(filePath, label) {
  try {
    if (!fs.existsSync(filePath)) return { ok: true, path: null, reason: "no existing file to back up" };
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const dest = path.join(BACKUP_DIR, `${path.basename(filePath, ".json")}.pre-${label}.${stamp}.json`);
    fs.copyFileSync(filePath, dest);
    // Confirm the copy actually landed, and that it is the SAME SIZE as the source. "Exists and is
    // non-empty" would accept a truncated copy and then let the original be deleted — which defeats
    // the entire point. Recoverability is the claim, so verify it rather than trusting copyFileSync.
    const src = fs.statSync(filePath);
    if (!fs.existsSync(dest)) return { ok: false, path: null, reason: "backup file missing after copy" };
    const copy = fs.statSync(dest);
    if (copy.size !== src.size) return { ok: false, path: null, reason: `backup truncated (${copy.size} of ${src.size} bytes)` };
    return { ok: true, path: dest, reason: "" };
  } catch (err) {
    return { ok: false, path: null, reason: err.message };
  }
}
// ── R-32 / UID 1616 — LOAD THE NOTIFICATION TRAY ────────────────────────────────────────────────
//
// PLACEMENT IS LOAD-BEARING, IN BOTH DIRECTIONS:
//   after  — the malformed branch needs backupStoreFile, defined immediately above. Same constraint
//            R-25/1550 hit on roles.json, and the same resolution.
//   before — nothing may PUSH before this runs. If the overdue sweep or the automation tick got in
//            first, the load would then splice the file's entries in UNDER them, or the push's own
//            save would write a tray that is missing everything on disk. Both are module scope, so
//            this executes before app.listen and therefore before any route or scheduler can fire.
//            The runtime assertion below is what keeps that true if either ever moves.
const NOTIFICATIONS_PATH = path.join(DATA_DIR, "notifications.json");
function loadNotifications() {
  // Ordering is asserted, not assumed. A pushed entry here means something ran before the load, and
  // the correct response is to keep BOTH rather than to silently drop either side.
  const pushedEarly = notifications.length;
  let raw = null;
  try {
    if (!fs.existsSync(NOTIFICATIONS_PATH)) {
      console.log(`[notifications] no ${path.basename(NOTIFICATIONS_PATH)} — first boot, starting with an empty tray`);
      return;
    }
    raw = fs.readFileSync(NOTIFICATIONS_PATH, "utf8");
  } catch (err) {
    console.error(`[notifications] UID 1616: could not READ ${NOTIFICATIONS_PATH} (${err.message}) — starting empty. The file is left untouched and un-backed-up: an unreadable file cannot be copied either, so recover it by hand BEFORE the next notification, which will overwrite it.`);
    return;
  }

  let parsed = null;
  let refusal = "";
  try {
    parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) refusal = `top level is ${parsed === null ? "null" : typeof parsed}, expected an array`;
  } catch (err) {
    refusal = `not valid JSON (${err.message})`;
  }

  // MALFORMED ⇒ BACK UP, THEN REFUSE — and the order is the whole point. Refusing on its own would be
  // fail-open here: the next pushNotification calls saveNotifications and OVERWRITES the file. So the
  // copy is taken FIRST, and if the copy fails the tray is still empty but the operator is told the
  // original is about to be lost rather than finding out afterwards.
  if (refusal) {
    const b = backupStoreFile(NOTIFICATIONS_PATH, "malformed-1616");
    console.error(
      `[notifications] UID 1616: ${path.basename(NOTIFICATIONS_PATH)} is malformed — ${refusal}. Starting with an EMPTY tray so the boot survives; no notification is invented. ` +
      (b.ok ? `Original backed up to ${b.path}.` : `*** BACKUP FAILED (${b.reason}) — the next notification WILL overwrite the original. Copy it aside now. ***`)
    );
    return;
  }

  // Entry-level normalisation. One bad row must not cost the whole tray, so rows are repaired or dropped
  // individually and the counts are reported. `read` and `audience` decide who SEES an entry, so a
  // malformed one is forced to the most conservative value rather than to a permissive default.
  const dropped = [];
  const repaired = [];
  const clean = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const e = parsed[i];
    if (!e || typeof e !== "object" || Array.isArray(e)) { dropped.push(`#${i} (${Array.isArray(e) ? "array" : e === null ? "null" : typeof e})`); continue; }
    if (typeof e.message !== "string" || !e.message) { dropped.push(`#${i} (no message)`); continue; }
    // A MESSAGE READ FROM DISK REACHES THE SAME RENDERED SURFACE AS A PUSHED ONE, so it gets the same
    // treatment. pushNotification neutralises through neutraliseForLedger at the bound derived above;
    // without this, a hand-edited or corrupted file would be the one way into the tray that skips the
    // character class and the bound entirely — which is exactly the gap the "fourth record writer"
    // comment on pushNotification exists to close. One writer with an exemption is not one writer.
    const message = neutraliseForLedger(e.message, NOTIFICATION_MESSAGE_MAX);
    const fixes = [];
    if (message !== e.message) fixes.push("message");
    const id = Number(e.id);
    if (!Number.isFinite(id) || id <= 0) fixes.push("id");
    if (typeof e.createdAt !== "string" || !Number.isFinite(Date.parse(e.createdAt))) fixes.push("createdAt");
    if (typeof e.audience !== "string") fixes.push("audience");
    if (typeof e.read !== "boolean") fixes.push("read");
    // 1888: per-person read state. An entry survives only when its key is an account id and its value a timestamp;
    // anything else is dropped, which reads as UNREAD (the conservative direction). A MISSING map is every row
    // written before 1888 and becomes {} without counting as a repair.
    const readBy = {};
    let readByBad = e.readBy !== undefined && (!e.readBy || typeof e.readBy !== "object" || Array.isArray(e.readBy));
    if (!readByBad && e.readBy) {
      for (const [k, v] of Object.entries(e.readBy)) {
        if (String(asPositiveId(k)) === k && typeof v === "string" && Number.isFinite(Date.parse(v))) readBy[k] = v;
        else readByBad = true;
      }
    }
    if (readByBad) fixes.push("readBy");
    if (fixes.length) repaired.push(`#${i}:${fixes.join("+")}`);
    clean.push({
      id: Number.isFinite(id) && id > 0 ? id : 0,     // 0 ⇒ reassigned below, after the real max is known
      type: typeof e.type === "string" ? e.type : "notice",
      message,
      // asPositiveId, not a bare finite/safe-integer check: a stored null reads back as 0 through
      // `Number(null)`, which is the trap that made the write-time resolver unreachable. It was live on
      // these two lines as well — every tray row written without a task came back from a restart pointing
      // at task 0 — and the sweep after F1 is what found them.
      taskId: asPositiveId(e.taskId),
      projectId: asPositiveId(e.projectId),
      audience: typeof e.audience === "string" ? e.audience : "managers",
      targetUser: typeof e.targetUser === "string" ? e.targetUser : null,
      targetAccountId: asPositiveId(e.targetAccountId),
      closingManagerAccountId: asPositiveId(e.closingManagerAccountId),
      dedupeKey: typeof e.dedupeKey === "string" ? e.dedupeKey : null,
      // An unparseable timestamp is deliberately repaired to the oldest possible value. Repairing it to
      // NOW would let malformed rows outrank genuine recent records and displace them at the count cap.
      createdAt: typeof e.createdAt === "string" && Number.isFinite(Date.parse(e.createdAt)) ? e.createdAt : new Date(0).toISOString(),
      readBy,
      read: e.read === true                           // anything non-boolean reads as UNREAD, never as read
    });
  }

  // R-35 — SORT BEFORE CAPPING, AND THE ORDER OF THE TWO RULES IS A DECISION.
  //
  // AGE FIRST, THEN COUNT. The age rule says what is still worth showing; the count cap is a resource
  // bound on the tray. Applying the resource bound first lets it discard records the age rule would have
  // kept — and, the part that matters, makes the survivors depend on WHERE a record sat in the file,
  // which is not a property of the record. Age first makes the surviving set a function of the records
  // alone: everything inside the window, then the newest MAX of those.
  //
  // MEASURED at the parent: 250 aged entries first and 10 fresh last gave ZERO survivors. The cap kept
  // the first 200 by file position — every one of them aged — and retention then dropped all 200. The
  // same 260 records with the fresh ten first kept all ten. Identical data, different arrangement,
  // different tray. Both orders are rows in docs/r32-notification-persistence-matrix.mjs.
  //
  // THE TRUNCATION STAYS. `splice(i, 0, ...clean)` passes one argument per entry, and a large enough
  // array exceeds the engine's argument limit and THROWS — at boot, inside the function whose whole job
  // is to survive a bad file. The fix is to make the cut fall on the right end, not to remove the cut;
  // the R-35/1b GUARD row exercises 260 well-formed fresh entries so that only the cap can do the work.
  //
  // AND IT IS THE SAME REASON EVERY FIELD ABOVE IS NORMALISED. This loader distrusts every VALUE in the
  // file because the file may be corrupt, and then trusted the file's ORDER without asserting it. A load
  // path cannot be of two minds about the same input. The order is now derived from the data.
  //
  // Every entry in `clean` carries a parseable createdAt by construction. An unparseable one was repaired
  // to the epoch above, so the comparison is total and malformed rows sort older than genuine recent
  // rows. The exact 250-malformed/60-genuine fixture proves they cannot displace valid records; the cap
  // and age rule then remove the malformed population rather than letting it outrank the real tray.
  clean.sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
  let overCap = 0;
  if (clean.length > NOTIFICATION_MAX_ENTRIES) {
    overCap = clean.length - NOTIFICATION_MAX_ENTRIES;
    clean.length = NOTIFICATION_MAX_ENTRIES;
  }
  // Splice, do not rebind — see the `const notifications` comment. Anything pushed early stays newest.
  notifications.splice(pushedEarly, 0, ...clean);

  // THE SEQUENCE MUST RESUME ABOVE WHAT IS ON DISK. Left at 1, the first notification after a restart
  // would collide with a persisted id, and POST /notifications/read marks BY ID — so marking the new one
  // read would mark the old one read too. Not in the brief; it is created by persistence itself.
  let maxId = 0;
  for (const e of notifications) if (Number.isFinite(e.id) && e.id > maxId) maxId = e.id;
  // DUPLICATE ids on disk corrupt exactly what a sequence collision corrupts, and for the same reason:
  // POST /notifications/read marks BY ID, so two entries sharing an id are always marked together. A
  // second occurrence is treated like a missing one and reassigned above the max. The first keeps the id,
  // so a well-formed file is untouched.
  const usedIds = new Set();
  let reassigned = 0;
  for (const e of notifications) {
    if (e.id && !usedIds.has(e.id)) { usedIds.add(e.id); continue; }
    e.id = ++maxId;
    usedIds.add(e.id);
    reassigned += 1;
  }
  notificationSeq = maxId + 1;

  const pruned = overCap + retainNotifications();
  console.log(`[notifications] loaded ${clean.length} of ${parsed.length} entry(ies) from ${path.basename(NOTIFICATIONS_PATH)}; ${pruned} pruned by retention (newest ${NOTIFICATION_MAX_ENTRIES}, max ${NOTIFICATION_MAX_AGE_DAYS}d); next id ${notificationSeq}`);
  if (reassigned) console.error(`[notifications] UID 1616: ${reassigned} entry(ies) had a missing or DUPLICATE id and were reassigned — a shared id makes one mark-read mark both`);
  if (dropped.length) console.error(`[notifications] UID 1616: dropped ${dropped.length} unusable entry(ies) — [${dropped.slice(0, 20).join(", ")}]`);
  if (repaired.length) console.error(`[notifications] UID 1616: repaired ${repaired.length} entry(ies) with malformed field(s) — [${repaired.slice(0, 20).join(", ")}]`);
  if (pushedEarly) console.error(`[notifications] UID 1616: ${pushedEarly} notification(s) were pushed BEFORE the load ran. Both sets were kept, but the load is supposed to come first — something now runs at module scope that did not before.`);
  // A load that changed anything holds a tray that differs from the file. Writing it back now means the
  // file matches memory from this instant, rather than from whenever the next push happens to occur.
  // R-35 — A LOAD THAT REMOVES EVERY RECORD TAKES A COPY FIRST.
  //
  // The malformed branch above already does this, for the reason stated there: refusing without a copy
  // is fail-open, because the next write overwrites the original. But that branch covers the failure
  // that ANNOUNCES itself. This is the one that looks like ordinary operation — the file parsed, every
  // entry in it was well-formed, and a restart after a gap longer than the retention window removed all
  // of them. Both paths end with an empty tray; only one of them was recoverable, and it was the one
  // somebody would have investigated anyway.
  //
  // THE CONDITION IS 'REMOVED EVERY RECORD', NOT 'REMOVED ANY'. A load that prunes some and keeps others
  // leaves the survivors on disk, and copying on every boot that prunes anything would fill the backup
  // directory with copies nobody asked for. That line is enforced from BOTH sides, by two rows: a load
  // that removes EVERY record leaves exactly one copy, and a load that prunes SOME records but not all
  // takes NO copy. It is a line, not a bound: a load that removes 249 of 250 records still takes no
  // copy, and nothing here limits how much a single boot may prune.
  //
  // Through backupStoreFile — the same boundary the malformed branch uses, which verifies the copy SIZE
  // against the source rather than trusting copyFileSync. A copy taken any other way would be a second
  // backup path wearing this one name.
  //
  // `notifications.length === pushedEarly` rather than `=== 0`: anything pushed before the load ran is
  // still in the array and is not part of what the file contributed. Comparing against 0 would miss the
  // wipe whenever a single early push happened to be present.
  // A FAILED COPY MUST STOP THE WRITE, NOT JUST WARN ABOUT IT.
  //
  // The first version of this branch printed `Copy it aside now` and then fell through to the write
  // below IN THE SAME SYNCHRONOUS TICK. The advice named a window of zero length: with DATA_DIR/backups
  // occupied by a regular file, twelve well-formed records were replaced by `[]` while the log said to
  // go and save them. A full disk is the same shape and likelier — copyFileSync needs the records' worth
  // of blocks and fails, while writeFileSync opens with 'w', truncating the original first and then
  // writing two bytes.
  //
  // The malformed branch above never had this shape: it RETURNS, so nothing writes until the next push,
  // and that is what makes its identical sentence actionable. And runStoreMigrationOnce, thirteen lines
  // below, already states the rule this branch was missing — if a required copy fails, nothing runs.
  //
  // WHAT THIS DOES NOT DO, stated because the malformed branch states it too: the next pushNotification
  // still calls saveNotifications and still overwrites. Skipping this boot's write buys the operator the
  // interval until then; it does not make the file safe. Asserted by the R-35/2b rows.
  let wipeCopyFailed = false;
  if (parsed.length > 0 && notifications.length === pushedEarly) {
    const wiped = backupStoreFile(NOTIFICATIONS_PATH, "emptied-1616");
    wipeCopyFailed = !wiped.ok;
    const where = wiped.ok
      ? `Original backed up to ${wiped.path}.`
      : `*** BACKUP FAILED (${wiped.reason}) — the file is LEFT INTACT and this boot will NOT write over it, but the next notification will. Copy it aside now. ***`;
    console.error(`[notifications] UID 1616: this load removed ALL ${parsed.length} record(s) from ${path.basename(NOTIFICATIONS_PATH)}. ${where}`);
  }
  // `!wipeCopyFailed &&` is the whole fix: every other reason to write still writes.
  if (!wipeCopyFailed && (dropped.length || repaired.length || pruned || reassigned)) saveNotifications();
}
loadNotifications();

function runStoreMigrationOnce(id, migrate, persist, opts = {}) {
  if (appliedRoleMigrations.includes(id)) return;
  // A migration that DELETES or REWRITES existing records declares the store files it puts at risk,
  // and the MACHINERY takes the copies. Putting this here rather than in each migration is the whole
  // point: a future destructive migration cannot forget to back up, which is precisely how the
  // clientName strip shipped unrecoverable. If any required copy fails, nothing runs.
  const taken = [];
  for (const p of (opts.backupPaths || [])) {
    const b = backupStoreFile(p, id);
    if (!b.ok) {
      console.error(`[migration] ${id} ABORTED: could not back up ${p} (${b.reason}) — nothing was changed, not recorded; it will be retried on the next start`);
      return;
    }
    if (b.path) taken.push(b.path);
  }
  if (taken.length) console.log(`[migration] ${id}: backup(s) written -> ${taken.join(", ")}`);
  // A migration ABORTS by returning false — e.g. it could not take a backup it requires. An abort must
  // NOT record the ledger entry, so the next start retries instead of skipping it forever.
  if (migrate() === false) {
    console.error(`[migration] ${id} ABORTED — not recorded; it will be retried on the next start`);
    return;
  }
  // persist() reports failure by returning false. saveAccounts/saveRoles used to swallow their write
  // errors, so the ledger could record a migration whose write never landed — and the one-shot guard
  // then skipped it forever. Ordering stays crash-safe in the same direction: persist BEFORE the
  // marker, so a crash between them re-runs an idempotent migration rather than losing it.
  if (persist() === false) {
    console.error(`[migration] ${id} applied in memory but the store write FAILED — not recorded; it will be retried on the next start`);
    return;
  }
  appliedRoleMigrations.push(id);
  saveRoleMigrations();
}
function runRoleMigrationOnce(id, migrate, opts = {}) { runStoreMigrationOnce(id, migrate, saveRoles, opts); }
// UID 1550 — preserve the ORIGINAL malformed file before anything below can overwrite it. This is the
// half that makes normalising safe rather than merely convenient: the in-memory value is now `[]`, and
// the UID 1528 normaliser writes roles.json on every boot, so without this copy the operator's mistyped
// field would be replaced by an empty list and the intent behind it lost. Placed here because
// backupStoreFile is not defined at the load site above, and here is still before the first writer.
if (malformedRoleFields.length) {
  const b = backupStoreFile(ROLES_PATH, "uid1550-malformed-array-field");
  console.error(b.ok
    ? `[roles] UID 1550: original roles.json copied to ${b.path} before any boot-time write`
    : `[roles] UID 1550: could NOT back up roles.json (${b.reason}) — the malformed field(s) stay empty in memory, and a boot-time write may replace them`);
}
runRoleMigrationOnce("2026-07-manager-lost", () => {
  const mgr = roles.find((r) => r.key === "manager");
  if (mgr && Array.isArray(mgr.allowedPages) && !mgr.allowedPages.includes("lost")) mgr.allowedPages.push("lost");
});
// Round 7 retires the old CRM screen, and its three page keys leave ALL_PAGES. A stored position that still lists
// one would have its next Save refused (PUT /roles/:key checks every allowedPages entry against ALL_PAGES), so they
// are stripped once, with a backup. It runs AFTER 2026-07-manager-lost, which adds "lost" to manager on a fresh
// store. Account-level allowedPages are left alone: an unknown key there grants nothing.
runRoleMigrationOnce("2026-09-drop-old-crm-page-keys", () => {
  const OLD_CRM_PAGES = ["crm", "activity", "lost"];
  const changed = [];
  roles.forEach((r) => {
    if (!Array.isArray(r.allowedPages)) return;
    const kept = r.allowedPages.filter((p) => !OLD_CRM_PAGES.includes(p));
    if (kept.length !== r.allowedPages.length) { r.allowedPages = kept; changed.push(String(r.key)); }
  });
  // Logged even at zero: a silent success is indistinguishable from a migration that never ran.
  console.log(`[migration] drop-old-crm-page-keys: removed the crm, activity and lost page keys from ${changed.length} position(s)${changed.length ? ` [${changed.join(", ")}]` : " — nothing to do"}`);
}, { backupPaths: [ROLES_PATH] });
// Drop legacy page keys that grant nothing. "recurring" and "progress" have NO nav item and NO view
// render: the real page is "closings" (gated separately in canAccessPage), and "progress" was merged
// into Kozman Insights by T1, surviving only as a redirect alias — so neither was ever reachable via a
// grant. They are removed from DEFAULT_ROLES/the seed here; stores seeded before this cleanup still
// carry them, and without this strip the drift check below would fire against every such role forever.
// Pure cleanup: nothing gains or loses a reachable page (verified — auditor still has no Closings).
runRoleMigrationOnce("2026-07-drop-dead-page-keys", () => {
  const DEAD_PAGES = ["recurring", "progress"];
  roles.forEach((r) => {
    if (Array.isArray(r.allowedPages)) r.allowedPages = r.allowedPages.filter((p) => !DEAD_PAGES.includes(p));
  });
}, { backupPaths: [ROLES_PATH] });
// Add the "senior" position to stores seeded before it existed. A DEFAULT_ROLES entry alone is INERT
// on any populated store: the seed at the load above only copies DEFAULT_ROLES when roles.json is
// absent/empty, so without this the drift check would just warn "'senior' in DEFAULT_ROLES but missing
// from roles.json" forever and the role would never appear in the registry. Copies the DEFAULT_ROLES
// entry verbatim so the drift check compares equal. MUST run after drop-dead-page-keys (that migration
// rewrites allowedPages across every role; ordering keeps this entry identical to its seed).
runRoleMigrationOnce("2026-07-add-senior-role", () => {
  if (roles.some((r) => r.key === "senior")) return;
  const seed = DEFAULT_ROLES.find((r) => r.key === "senior");
  if (!seed) return;
  roles.push(JSON.parse(JSON.stringify(seed)));
  console.log("[migration] added the 'senior' position to roles.json");
});
// The T1 clientId backfill that stood here is REMOVED — it existed only to tag one account (Nexora)
// with res.partner 91, and Nexora is no longer a client. Nothing generalised from it: the constant had
// exactly three references, all inside that migration; sanitizeClientId has no default branch; and no
// provisioning or onboarding path ever referenced it. A future client therefore receives a clientId
// only from an explicit write, which is the behaviour that was always intended.
//
// The ledger entry "2026-07-add-clientid-nexora" is deliberately LEFT in the store. It is inert —
// appliedRoleMigrations is only ever .includes()-tested, and with the code gone nothing can re-run
// either way — so editing the ledger would be a live data mutation with no upside.
//
// T1 Ticket 2: clientName becomes DERIVE-ONLY. The stored field was orphan data — hand-written, no
// endpoint ever wrote it as authority, and it was a guess rather than a fact. publicAccount now
// derives it from clientId on every response, so a stored copy can only drift or tempt a future
// change to "fix" the portal by writing the orphan again. Strip it. (This previously noted that it
// must run after the clientId backfill; that constraint disappears with the backfill. It strips
// clientName from EVERY account unconditionally, so it never depended on the backfill's result —
// verified before removing the block above.)
runStoreMigrationOnce("2026-07-drop-stored-clientname", () => {
  // wouldGoDark GATE (#1187): refuse the strip if any CLIENT account has a clientName but no valid
  // clientId. Post-#136 the stored clientName is orphan display data (callerClientRef reads clientId
  // ONLY), so this is NOT data-loss prevention — the machinery already backs the store up. It is a
  // FAIL-LOUD check: such an account is un-provisioned (already dark by clientId), and stripping its
  // name silently discards the only hint of which company it was for. Abort with an actionable message
  // pointing at the control that now EXISTS (T1.3's company picker) and DON'T record, so the next start
  // retries once the account is provisioned. Truthiness, not key-presence (runtime treats ""/whitespace/
  // null as dark); PRESENCE of a clientId, never Odoo resolution (this runs at boot when Odoo may be
  // down — a set-but-unresolvable id is a runtime fail-closed concern, not the gate's).
  const wouldGoDark = accounts.filter((a) =>
    a.roleKey === "client" && String(a.clientName || "").trim() !== "" && sanitizeClientId(a.clientId) === null
  );
  if (wouldGoDark.length) {
    console.error(`[migration] drop-stored-clientname ABORTED: ${wouldGoDark.length} client account(s) carry a clientName but no client company (clientId). Assign each a Client company (Org & Teams → Edit → Client company), then restart. Nothing was changed:`);
    for (const a of wouldGoDark) console.error(`[migration]   account #${a.id} <${a.email}> clientName=${JSON.stringify(a.clientName)}`);
    return false; // abort — not recorded by runStoreMigrationOnce, retried on the next start
  }
  // REPORT BEFORE DESTROYING. This deletes a field in place, and the values it removes exist nowhere
  // else — the first time it ran there was no backup and no record of what went, so a client reporting
  // missing data could not be diagnosed or reversed. Order is deliberate: enumerate, back up, print
  // exactly what is about to go, and only then strip.
  const doomed = accounts
    .filter((a) => "clientName" in a)
    .map((a) => ({ id: a.id, email: a.email, clientName: a.clientName }));
  if (!doomed.length) {
    // Logged even when there is nothing to do: a silent success is otherwise indistinguishable from
    // a migration that never ran, which is exactly what makes a "no re-fires" check meaningless.
    console.log("[migration] drop-stored-clientname: no account carries a stored clientName — nothing to strip");
    return true;
  }
  // The backup is taken by runStoreMigrationOnce before this runs (see backupPaths below) — the
  // machinery owns it so no destructive migration can forget it.
  console.log(`[migration] drop-stored-clientname: stripping clientName from ${doomed.length} account(s):`);
  for (const d of doomed) console.log(`[migration]   account #${d.id} <${d.email}> clientName=${JSON.stringify(d.clientName)}`);
  for (const a of accounts) delete a.clientName;
  console.log(`[migration] drop-stored-clientname: stripped ${doomed.length} account(s) — clientName is now derived from clientId`);
  return true;
}, saveAccounts, { backupPaths: [ACCOUNTS_PATH] });
// Round 7 retires seven capability names with the old CRM screen (shared/company-role-model.mjs). UID 1528 below
// drops them from roles.json; nothing cleaned ACCOUNT rows, and PUT /accounts/:id refuses overrides that name an
// unknown capability, so the next member edit of such an account would fail with 400. Every name that is not in
// CAPABILITY_KEYS is stripped from capabilityOverrides.allow, capabilityOverrides.deny and the legacy per-account
// capabilities list, once, with a backup. The store is written only if something changed, and the log names
// account ids and capability names only.
{
  let retiredCapabilityNamesStripped = false;
  runStoreMigrationOnce("2026-09-drop-retired-capability-names", () => {
    const known = new Set(CAPABILITY_KEYS);
    const nameOnly = (value) => (typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value) ? value : "<not a capability name>");
    const changes = [];
    for (const a of accounts) {
      if (!a || typeof a !== "object") continue;
      const dropped = [];
      const keep = (list) => list.filter((key) => {
        if (typeof key === "string" && known.has(key)) return true;
        dropped.push(nameOnly(key));
        return false;
      });
      if (Array.isArray(a.capabilities)) {
        const kept = keep(a.capabilities);
        if (kept.length !== a.capabilities.length) a.capabilities = kept;
      }
      const overrides = a.capabilityOverrides;
      if (overrides && typeof overrides === "object" && !Array.isArray(overrides)) {
        for (const side of ["allow", "deny"]) {
          if (!Array.isArray(overrides[side])) continue;
          const kept = keep(overrides[side]);
          if (kept.length !== overrides[side].length) overrides[side] = kept;
        }
      }
      if (dropped.length) changes.push({ id: a.id, dropped: [...new Set(dropped)] });
    }
    retiredCapabilityNamesStripped = changes.length > 0;
    if (!changes.length) {
      // Logged even at zero: a silent success is indistinguishable from a migration that never ran.
      console.log(`[migration] drop-retired-capability-names: examined ${accounts.length} account(s) — no stored capability name outside the vocabulary; nothing to strip`);
      return true;
    }
    for (const c of changes) console.log(`[migration]   account #${Number(c.id)}: dropped [${c.dropped.join(", ")}]`);
    console.log(`[migration] drop-retired-capability-names: stripped retired capability name(s) from ${changes.length} account(s)`);
    return true;
  }, () => (retiredCapabilityNamesStripped ? saveAccounts() : true), { backupPaths: [ACCOUNTS_PATH] });
}
// T1.4b: seed the phase DECLARATION onto every service template, IN THE PERSISTED FILE.
// THIS MIGRATION IS NOT OPTIONAL, and the reason is a trap worth stating: loadServiceTemplates returns
// the persisted file WHOLE (`if (Array.isArray(raw) && raw.length) return raw;`), so editing
// BUILTIN_TEMPLATES is a NO-OP on any install that has already booted once — and a harness on a fresh
// DATA_DIR would never catch that, because a fresh directory has no persisted file and falls back to the
// built-ins. It would pass every test and do nothing in production.
//
// The seed reproduces TODAY's classification EXACTLY — the portal's own /data.*collection/i test on the
// stage name — so this changes no behaviour. It only turns a regex buried in a browser view into an
// explicit, editable declaration that later gets pinned per stage id.
runStoreMigrationOnce("2026-07-declare-stage-phases", () => {
  let declared = 0;
  for (const t of projectTemplates) {
    if (!t || typeof t !== "object") continue;
    if (t.stagePhases && typeof t.stagePhases === "object" && !Array.isArray(t.stagePhases)) continue; // already declared — never overwrite an operator's edit
    const names = Object.keys(t.stages || {});
    if (!names.length) continue;
    const map = {};
    // R-11 R-1: fold the key, matching sanitizeStagePhases. Under this rule two stage names differing
    // only by case both resolve to the same phase, so folding cannot lose a distinction — but leaving
    // them raw would seed, from the migration itself, exactly the collision the fold exists to prevent.
    for (const n of names) map[String(n).trim().toLowerCase()] = /data.*collection/i.test(n) ? "collection" : "internal";
    t.stagePhases = map;
    declared++;
  }
  // Logged even at zero: a silent success is indistinguishable from a migration that never ran.
  console.log(`[migration] declare-stage-phases: declared stage phases on ${declared} service template(s)${declared ? "" : " — nothing to do"}`);
  return true;
}, saveServiceTemplates, { backupPaths: [SERVICE_TEMPLATES_PATH] });
// AUD-T1-01 (R-1b) — RE-DERIVE every stored pin from the templates as they stand now, and drop the ones
// that no longer validate.
//
// stagePhaseOf now revalidates on every read, so a stale pin is already non-authoritative and the value
// SERVED is correct without this. The migration is about the FILE: a pin written while a template was
// poisoned should not sit on disk looking legitimate, because `collection/name` is indistinguishable from
// a pin that was always right. It re-derives rather than trusts — deliberately, because whether any live
// template ever carried a mis-declared phase is unknown (the audit could not verify it), so a migration
// that only fixed "known-bad" rows would be a guess. Every row is rebuilt from the current declaration.
//
// It runs ONCE by id, like its siblings; the read-time validation is what protects every boot after.
runStoreMigrationOnce("2026-07-revalidate-stage-phase-pins", () => {
  let corrected = 0, dropped = 0, kept = 0;
  for (const [id, rec] of Object.entries(stagePhases)) {
    const declared = rec && rec.stageName ? resolveStagePhaseByName(rec.stageName) : null;
    if (!declared) {
      // No live template declares this stage name (or they disagree) — the pin cannot be justified.
      delete stagePhases[id];
      dropped++;
    } else if (declared !== rec.phase) {
      stagePhases[id] = { ...rec, phase: declared, healedFrom: rec.phase, healedAt: new Date().toISOString() };
      corrected++;
    } else kept++;
  }
  console.log(`[migration] revalidate-stage-phase-pins: ${kept} pin(s) confirmed, ${corrected} corrected against the template, ${dropped} dropped as unjustifiable${corrected || dropped ? "" : " — nothing to do"}`);
  return true;
  // Persist unless there is genuinely nothing to record: a FRESH install (no pins AND no existing file)
  // should not gain an empty stage-phases.json it never had. The `existsSync` half is load-bearing — an
  // earlier version tested only "are there pins now", which silently skipped the write when the migration
  // dropped the LAST unjustifiable pin, leaving the ghost on disk. Removing the final row is a change.
}, () => ((Object.keys(stagePhases).length || fs.existsSync(STAGE_PHASES_PATH)) ? saveStagePhases() : true), { backupPaths: [STAGE_PHASES_PATH] });
// Re-rank the built-in positions onto the operator's 5-tier hierarchy (admin > leadership > manager >
// senior > employee). Mirrors ROLE_RANK so the badge in Settings agrees with the guards; the guards
// themselves read ROLE_RANK and are unaffected by this file either way. Custom positions are left
// alone — an operator chose their ordering, and they are rank-FLOOR to the guards regardless.
runRoleMigrationOnce("2026-07-role-rank-hierarchy", () => {
  const wanted = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.key, r.rank]));
  let changed = 0;
  roles.forEach((r) => {
    if (r.isCustom || !Object.prototype.hasOwnProperty.call(wanted, r.key)) return;
    if (r.rank !== wanted[r.key]) { r.rank = wanted[r.key]; changed++; }
  });
  if (changed) console.log(`[migration] re-ranked ${changed} position(s) onto the 5-tier hierarchy`);
}, { backupPaths: [ROLES_PATH] });
// Member management became its own capability, split out of manageRoles. Without this fill, every
// existing store would show the Org member controls to nobody but admin/ceo (who pass via accountCan's
// short-circuit) — the capability would be absent from coo/cfo/hr_head/operations and the UI, which
// now gates on it, would hide the controls the operator expects those five to have.
runRoleMigrationOnce("2026-07-add-managemembers-capability", () => {
  const holders = new Set(["admin", "ceo", "coo", "cfo", "hr_head", "operations"]);
  let changed = 0;
  roles.forEach((r) => {
    if (!holders.has(r.key) || !Array.isArray(r.actions) || r.actions.includes("manageMembers")) return;
    r.actions.push("manageMembers"); changed++;
  });
  if (changed) console.log(`[migration] granted manageMembers to ${changed} position(s)`);
});
// R-22b — the firm-wide job trigger became its own capability (`runFirmWideJobs`), split out of the
// createEngagement guard that held it at base. Exactly the same fill as manageMembers above, for exactly
// the same reason: DEFAULT_ROLES only seeds a store that does NOT already exist, so without this every
// deployed roles.json would keep the three routes for admin and ceo alone — the two accountCan
// short-circuits — and coo, hr_head and manager would lose a trigger they hold today. That is a
// NARROWING BY OMISSION: nothing in the diff says it, and the holder set changes anyway.
//
// IT ASKS THE STORE WHO HELD THE TRIGGER — it does not re-derive that from the code table.
//
// The base guard was `accountCan(req.account, "createEngagement")`, so the positions that could fire
// these routes were "whoever holds createEngagement IN THIS FILE", never a fixed list of keys. The first
// version of this migration hardcoded `["admin","ceo","coo","hr_head","manager"]` — the DEFAULT_ROLES
// answer — and that is wrong in BOTH directions on any store an operator has edited through
// Settings → Positions (every built-in except admin/ceo is `locked: false`, and custom positions can be
// minted holding anything):
//
//   NARROWING — grant `createEngagement` to `operations`, or to a custom position, and it could trigger
//   these routes at base. Keyed by NAME it is skipped here, and 403s after the upgrade.
//
//   WIDENING, the worse one — REMOVE `createEngagement` from `manager` and it was refused at base.
//   Keyed by NAME it is granted `runFirmWideJobs` anyway, so an authority the operator deliberately
//   took away is handed back by an upgrade, silently, to a route that writes firm-wide.
//
// So the predicate is the CAPABILITY, not the key. `admin`/`ceo` need no special case: `accountCan`
// short-circuits true for both, and the UID 1537 repair below assigns them `[...ALL_ACTIONS]` — which
// contains this name — on every boot.
//
// LEDGERED (runs once ever), unlike the admin/ceo repair below, and the difference is deliberate: this
// is a one-time seed of a NEW name onto existing positions, so an operator who later removes it must
// see it stay removed. The admin/ceo full-access invariant is the opposite case — it must re-assert on
// every boot, which is why it lives in the normaliser instead.
// UID 1606a — fill EXISTING stores with `manageClientContacts`. DEFAULT_ROLES is only the SEED for a
// store that does not exist yet, so a capability added there reaches no deployed environment; every
// live box already has a roles.json and that branch has not run there in a long time.
//
// THIS ONE KEYS ON ROLE NAMES, AND THAT IS CORRECT HERE — the exact inverse of R-22b's finding, so it
// needs stating rather than looking like the same mistake. R-22b's migration was wrong to key on names
// because its base authority WAS a capability (`accountCan(createEngagement)`), which an operator can
// move around in Settings, so the store was the only place that knew the holder set. Here the base
// authority for these three routes is a HARDCODED ROLE LIST in ContactsView (`canManageContacts`), and
// the server had no capability check at all on two of them. There is no capability to ask the store
// about. The role list IS the base holder set, so reproducing it is asking the authority that actually
// decided, not re-deriving one that exists elsewhere.
//
// An operator who later removes this capability from a position must see it stay removed, so this is
// ledgered (one-shot) rather than repaired every boot.
runRoleMigrationOnce("2026-08-add-manageclientcontacts-capability", () => {
  // The list ContactsView gated Edit/Delete on, minus admin/ceo, which accountCan short-circuits.
  const BASE_HOLDERS = ["coo", "cfo", "hr_head", "operations", "manager"];
  let changed = 0;
  const granted = [];
  roles.forEach((r) => {
    if (!Array.isArray(r.actions)) return;
    if (r.actions.includes("manageClientContacts")) return;   // already present — idempotent
    if (!BASE_HOLDERS.includes(r.key)) return;
    r.actions.push("manageClientContacts"); changed++; granted.push(r.key);
  });
  // Positively reported: silence must never be readable as "nothing to do". A custom position an
  // operator created is deliberately NOT granted — it was never in the screen's role list, so it never
  // had this access, and inventing it here would be a widening nobody asked for.
  console.log(`[migration] UID 1606a: granted manageClientContacts to ${changed} position(s)`
    + `${granted.length ? ` [${granted.join(", ")}]` : ""} — the role list ContactsView gated Edit/Delete on`
    + `; examined ${roles.length} position(s)`);
});
runRoleMigrationOnce("2026-08-add-runfirmwidejobs-capability", () => {
  let changed = 0;
  const granted = [];
  roles.forEach((r) => {
    if (!Array.isArray(r.actions)) return;
    if (r.actions.includes("runFirmWideJobs")) return;        // already present — idempotent
    if (!r.actions.includes("createEngagement")) return;      // ASK THE STORE: did this position hold the trigger?
    r.actions.push("runFirmWideJobs"); changed++; granted.push(r.key);
  });
  if (changed) console.log(`[migration] granted runFirmWideJobs to ${changed} position(s) [${granted.join(", ")}] — every position holding createEngagement, which is exactly who could fire these routes at base`);
});
// Role split: approval requests now route to receiveApprovalNotices instead of the role names manager, admin,
// ceo, coo and cfo. manager and cfo get it through the oversight template, admin and ceo through full access;
// the coo name's template (Head of P&O) is shared with hr_head, which was never a recipient, so the STORED coo
// row gets it here instead. That is the old recipients, by the old rule's own key, PLUS the Operations Manager,
// who holds it through the operations_manager template (the operator's 22 Sep decision, "today's recipients plus
// Emam"): a new recipient, not a kept one.
runRoleMigrationOnce("2026-09-receive-approval-notices", () => {
  const granted = [];
  roles.forEach((r) => {
    if (r?.key !== "coo" || !Array.isArray(r.actions) || r.actions.includes("receiveApprovalNotices")) return;
    r.actions.push("receiveApprovalNotices"); granted.push(r.key);
  });
  console.log(`[migration] receiveApprovalNotices granted to ${granted.length ? granted.join(", ") : "no stored row (already held)"}: the coo name received approval requests by name`);
});
// Retire "odoo_admin" (ERP Admin). It was never a real position: NO dashboard account has ever carried
// it — it existed only because App.jsx stamped the Odoo Administrator with it when building the
// persona list, and it then leaked into six hardcoded permission arrays that disagreed with each other
// (it could DELETE accounts server-side while the Org UI hid every member control from it).
//
// Any account still carrying it is remapped to odoo_user — a real, low-privilege position — rather
// than left pointing at a key with no registry entry. Both outcomes fail closed (an unresolvable
// roleKey grants nothing and ranks at the FLOOR), but an orphan roleKey is invisible in the UI and
// would read as a bug; a real low position is legible. The frontend fallbacks that used to grant
// odoo_admin near-full page access are removed in the same commit — leaving them would have turned
// this removal into a fail-OPEN, since canAccessPage/canPerform only consult the registry FIRST and
// fall through to hardcoded role lists when the key is missing.
runStoreMigrationOnce("2026-07-remove-odoo-admin-role", () => {
  let remapped = 0;
  accounts.forEach((a) => { if (a.roleKey === "odoo_admin") { a.roleKey = "odoo_user"; remapped++; } });
  const had = roles.some((r) => r.key === "odoo_admin");
  roles = roles.filter((r) => r.key !== "odoo_admin");
  if (had) console.log(`[migration] removed the 'odoo_admin' position${remapped ? ` and remapped ${remapped} account(s) to odoo_user` : " (no accounts carried it)"}`);
}, () => {
  // Both writes always attempt (no short-circuit), and the pair reports failure if EITHER half failed.
  // This migration rewrites two files, so a partial write leaves accounts referencing a role that no
  // longer exists — reporting false keeps the ledger unmarked so the next start repairs it.
  const rolesOk = saveRoles();
  const accountsOk = saveAccounts();
  return rolesOk && accountsOk;
}, { backupPaths: [ROLES_PATH, ACCOUNTS_PATH] });
// ── UID 1528 — DROP CAPABILITY NAMES THAT ARE NO LONGER IN THE VOCABULARY ───────────────────────
//
// WHAT THE [roles] DRIFT LINE BELOW HAS BEEN SAYING ALL ALONG. It has appeared in every boot log for
// the length of this project and nobody had established why: roles.json carries SEVENTEEN distinct
// capability names while DEFAULT_ROLES defines nine. The extra seven — approveHrTicket, createTicket,
// updateActionTicket, syncTicketToOdoo, seeFinancials, seeInternalNotes, uploadDocument — exist ONLY in
// the live store. They are in no guard, no DEFAULT_ROLES entry and no Settings list, and they never
// were: they predate ASSIGNABLE_ACTIONS, which now filters them out of any save. So they are already
// inert and unwritable; the harm is a Settings screen offering nothing and a drift line nobody can read.
//
// A CODE MIGRATION, NOT A HAND EDIT OF roles.json. Editing the live store over SSH fixes one machine,
// leaves no diff anyone can audit later, and prevents no recurrence — these names persist precisely
// because nothing removed them at boot.
//
// IDEMPOTENT, AND IT SAYS SO POSITIVELY. A second boot finding nothing is indistinguishable from a
// migration that did not run, so this logs an affirmative line on EVERY boot naming what it examined.
// Silence means it did not run; it never means "nothing to do".
// ── UID 1549 / 1548 — THE INTEGRITY CHECK, READ FROM DISK, OVER EVERY POSITION ───────────────────
//
// Two defects this replaces, both measured:
//
//   1. IT NEVER RAN ON THE PATH THAT REPORTS SUCCESS. The old leak check sat after the early return
//      below, so a store that needed no repair printed "0 full-access drift" having checked nothing.
//      The success path was exactly the path the check did not cover — could-not-check reading as
//      clean, inside a repair built to close a legibility defect.
//   2. IT READ MEMORY AND CALLED IT "THE SAVED STATE". The old check filtered the in-memory `roles`
//      array immediately after assigning `FULL_ACCESS_ACTIONS` to the very roles it inspected, so it
//      could not fail: it re-read the assignment, not the write. Its comment said the opposite. This
//      one re-reads roles.json FROM DISK, so it is an assertion about what was actually persisted.
//
// It also covers CUSTOM positions, which nothing else does — see the note on warnRoleDrift below.
function readRoleStoreFromDisk() {
  try {
    const parsed = JSON.parse(fs.readFileSync(ROLES_PATH, "utf8"));
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r === "object") : null;
  } catch { return null; }
}
// Returns named findings. EMPTY means checked-and-clean; NULL means could-not-check, which the caller
// must not report as clean — that conflation is the defect above.
function roleStoreIntegrityFindings(store) {
  if (!store) return null;
  const findings = [];
  const acts = (r) => (Array.isArray(r.actions) ? r.actions : []);
  // (a) An off-by-default capability held INHERENTLY by a full-access position. Granting one to an
  //     ordinary position is a supported operator action (that is what GRANTABLE_CAPABILITIES means),
  //     so only admin/ceo are wrong here — they hold what they hold by rule, not by grant.
  for (const r of store) {
    if (!["admin", "ceo"].includes(r.key)) continue;
    const bad = acts(r).filter((a) => GRANTABLE_CAPABILITIES.includes(a));
    if (bad.length) findings.push(`${r.key} holds off-by-default [${bad.join(", ")}] inherently`);
  }
  // (b) The firm-wide-job / delivery-milestone incoherence, over EVERY position including custom ones.
  //     `runFirmWideJobs` reaches scanClosings() indirectly (runOverdueScan -> scanClosings), while the
  //     direct route POST /closings/scan demands `createEngagement`. A position holding the first and
  //     not the second reaches the effect through the wrapper while being refused the front door.
  //     admin/ceo are exempt: accountCan short-circuits true for both, so they hold everything anyway.
  for (const r of store) {
    if (["admin", "ceo"].includes(r.key)) continue;
    if (acts(r).includes("runFirmWideJobs") && !acts(r).includes("createEngagement")) {
      findings.push(`${r.key}${r.isCustom ? " (custom)" : ""} holds runFirmWideJobs without createEngagement — reaches scanClosings() via runOverdueScan while POST /closings/scan refuses it`);
    }
  }
  return findings;
}
// Reports findings and answers "may the affirmative line be printed?". Could-not-check is NOT clean.
function reportRoleStoreIntegrity(where) {
  const findings = roleStoreIntegrityFindings(readRoleStoreFromDisk());
  if (findings === null) {
    console.error(`[roles] UID 1549: could NOT re-read roles.json from disk (${where}) — integrity NOT verified. This is not a clean result.`);
    return false;
  }
  for (const f of findings) console.error(`[roles] UID 1549: ${f}`);
  return findings.length === 0;
}
(function normaliseRoleActions() {
  const known = new Set(ASSIGNABLE_ACTIONS);
  const affected = roles
    .map((r) => ({ key: r.key, before: [...(r.actions || [])], drop: (r.actions || []).filter((a) => !known.has(a)) }))
    .filter((x) => x.drop.length);

  // ── UID 1537 — THE admin/ceo DRIFT, AS THE CLASS RATHER THAN AS ONE CAPABILITY ─────────────────
  //
  // The other half of the same drift line. admin and ceo are seeded `[...ALL_ACTIONS]`, so every
  // capability ADDED to the vocabulary later lands in DEFAULT_ROLES and never in a store that already
  // exists — `manageIntegrations` was missing from both on disk, and `runFirmWideJobs` would have been
  // the next one. The drift check compares sorted-JSON EQUALITY, so it reports `admin.actions` and
  // `ceo.actions` until the stored list equals ALL_ACTIONS exactly.
  //
  // WHY HERE AND NOT A LEDGERED MIGRATION. runRoleMigrationOnce fires once ever and is recorded, so
  // repairing this with one would fix today's two names and leave the NEXT vocabulary addition drifting
  // exactly the same way, needing another migration. This IIFE runs on every boot, so expressing the
  // invariant here closes it for every future addition rather than for one capability.
  //
  // EQUALITY, NOT SUPERSET: a repair that appends what is missing without pruning what is extra still
  // drifts, because the drift check is an equality. So the list is ASSIGNED, not merged.
  //
  // ALL_ACTIONS, NOT `known`. `known` is ASSIGNABLE_ACTIONS = ALL_ACTIONS + GRANTABLE_CAPABILITIES, and
  // GRANTABLE_CAPABILITIES holds `resetPassword`, which is off by default for everyone including ceo
  // and inherent to admin alone (hasCapability special-cases admin, NOT ceo — see :6870). Repairing
  // against `known` is the obvious one-liner and it would hand ceo an inherent password reset it must
  // not have. The refusal below makes that mistake impossible to make silently later.
  //
  // WHAT THIS CAN OVERWRITE, CHECKED RATHER THAN ASSUMED: PUT /roles/:key already refuses these two
  // outright — "Administrator and CEO positions are locked to full access." (:7579) — so there is no
  // supported way to give the admin or ceo POSITION a capability that this assignment could take back.
  // It can only ever revert a HAND EDIT of roles.json, which is the divergence it exists to close: the
  // store had drifted from a rule the API already enforces. The per-USER grant (account.capabilities,
  // Org & Teams → member dialog) is a different store and is untouched, and remains the way to give an
  // individual reset authority. Granting is likewise unaffected: roleActionGrantError judges by
  // accountCan, which short-circuits true for admin/ceo (:2163), so neither loses the ability to
  // configure any other position.
  const FULL_ACCESS_KEYS = ["admin", "ceo"];
  // Role split: a Managing Partner POSITION row is held at full access exactly as the ceo row is.
  const isFullAccessRow = (r) => FULL_ACCESS_KEYS.includes(r?.key) || r?.positionOf?.template === "company_ceo";
  const sameSet = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...b].sort());
  //
  // FULL ACCESS = ALL_ACTIONS **MINUS** the off-by-default names, computed here rather than assumed.
  // Normally the two are identical (GRANTABLE_CAPABILITIES ∩ ALL_ACTIONS = ∅) and this changes nothing.
  //
  // IT STRIPS RATHER THAN REFUSES, AND THE FIRST VERSION HAD THIS WRONG. That version bailed out with
  // `return` if ALL_ACTIONS ever came to contain a grantable name, logging "roles.json is unchanged".
  // That was FAIL-OPEN and the message was false: DEFAULT_ROLES seeds `[...ALL_ACTIONS]` onto ceo
  // BEFORE this runs, the `return` disabled the only code that would strip it, and the unconditional
  // saveRoles() at the end of the migration block (:7395) then PERSISTED it. The refusal turned a
  // self-healing drift into a permanent grant of `resetPassword` to ceo — the exact outcome it was
  // written to prevent.
  //
  // So a misconfiguration is loud but never permissive: the off-by-default name is removed from
  // admin/ceo regardless, and admin/ceo then report as DRIFT against DEFAULT_ROLES until ALL_ACTIONS is
  // corrected. A standing drift line is the right price for never inherently granting `resetPassword`.
  const leaked = ALL_ACTIONS.filter((a) => GRANTABLE_CAPABILITIES.includes(a));
  const FULL_ACCESS_ACTIONS = ALL_ACTIONS.filter((a) => !GRANTABLE_CAPABILITIES.includes(a));
  if (leaked.length) {
    console.error(`[roles] UID 1537: ALL_ACTIONS carries off-by-default capability(ies) [${leaked.join(", ")}] — STRIPPING them from admin/ceo anyway, because ceo must never hold them inherently. admin/ceo will now report as DRIFT until ALL_ACTIONS is corrected; that is the correct loud outcome, not a reason to relax this.`);
  }
  const drifted = roles.filter((r) => isFullAccessRow(r) && !sameSet(r.actions, FULL_ACCESS_ACTIONS));

  if (!affected.length && !drifted.length) {
    console.log(`[roles] UID 1528: examined ${roles.length} role(s) against ${known.size} assignable name(s) — 0 unknown. Already normalised.`);
    // UID 1549 — the integrity check runs HERE, on the success path, BEFORE the affirmative line. This
    // is the branch a healthy store takes on every boot after the first, so it is the branch that was
    // reporting "0 full-access drift" having verified nothing.
    if (reportRoleStoreIntegrity("nothing-to-repair path")) {
      console.log(`[roles] UID 1537: admin/ceo actions equal full access (${FULL_ACCESS_ACTIONS.length} name(s)) — 0 full-access drift; store integrity re-read from disk — 0 finding(s).`);
    } else {
      console.error("[roles] UID 1549: the affirmative line is WITHHELD — the store was not verified clean. Fix the finding(s) above; nothing was changed here.");
    }
    return;
  }
  for (const r of drifted) {
    const missing = FULL_ACCESS_ACTIONS.filter((a) => !(r.actions || []).includes(a));
    const extra = (r.actions || []).filter((a) => !FULL_ACCESS_ACTIONS.includes(a));
    console.warn(`[roles] UID 1537: ${r.key} drifts from ALL_ACTIONS — missing [${missing.join(", ")}], extra [${extra.join(", ")}]`);
  }

  // The BEFORE state per role goes in the log as well as the backup: a backup is a file someone has to
  // go and find, and the question "what did this role hold before?" is asked from the log first.
  for (const a of affected) {
    console.warn(`[roles] UID 1528: ${a.key} before = [${a.before.join(", ")}]`);
    console.warn(`[roles] UID 1528: ${a.key} dropping ${a.drop.length} unknown name(s) = [${a.drop.join(", ")}]`);
  }

  const backup = backupStoreFile(ROLES_PATH, "uid1528-unknown-actions");
  if (!backup.ok) {
    console.error(`[roles] UID 1528: ABORTED — backup failed (${backup.reason}). roles.json is unchanged.`);
    return;
  }
  console.log(`[roles] UID 1528: backup ${backup.path || "(no existing file — nothing to lose)"}`);

  for (const r of roles) {
    if (Array.isArray(r.actions)) r.actions = r.actions.filter((a) => known.has(a));
  }
  // UID 1537 — ASSIGNED, so the result is an equality rather than a superset. Only roles that are
  // actually present are touched: a store missing `ceo` entirely is real drift for warnRoleDrift to
  // report, not something to invent an entry for here.
  for (const r of roles) {
    if (isFullAccessRow(r)) r.actions = [...FULL_ACCESS_ACTIONS];
  }
  if (!saveRoles()) {
    console.error("[roles] UID 1528: save FAILED — the in-memory roles are normalised but the store is not. Restore from the backup above.");
    return;
  }

  // The positive idempotence assertion, made in THIS boot rather than deferred to the next one: re-run
  // the same filter over the saved state and require zero. If a second pass still found unknown names,
  // the next boot would repeat the whole migration and the backup directory would grow every restart.
  const residue = roles.flatMap((r) => (r.actions || []).filter((a) => !known.has(a)));
  if (residue.length) {
    console.error(`[roles] UID 1528: NOT IDEMPOTENT — ${residue.length} unknown name(s) survive the write: [${[...new Set(residue)].join(", ")}]`);
    return;
  }
  // The same positive re-check for the full-access repair, and it is the assertion that matters most:
  // it re-reads the SAVED state rather than trusting the assignment above, and it names resetPassword
  // explicitly because granting it to ceo is the specific way this repair goes wrong.
  const stillDrifted = roles.filter((r) => isFullAccessRow(r) && !sameSet(r.actions, FULL_ACCESS_ACTIONS)).map((r) => r.key);
  if (stillDrifted.length) {
    console.error(`[roles] UID 1537: NOT REPAIRED — [${stillDrifted.join(", ")}] still diverge from ALL_ACTIONS after the write.`);
    return;
  }
  // UID 1549 — the post-write check now re-reads roles.json FROM DISK. The version it replaces filtered
  // the in-memory array it had just assigned `FULL_ACCESS_ACTIONS` to, so it could not fail; this one
  // can, because the write is what it reads.
  const writeVerified = reportRoleStoreIntegrity("post-write");
  const dropped = affected.reduce((n, a) => n + a.drop.length, 0);
  console.log(`[roles] UID 1528: dropped ${dropped} unknown name(s) across ${affected.length} role(s); re-checked after write — 0 remain. A second boot is a no-op.`);
  if (!writeVerified) {
    console.error("[roles] UID 1537: the affirmative line is WITHHELD — the SAVED store did not verify clean. See the finding(s) above.");
    return;
  }
  console.log(`[roles] UID 1537: repaired ${drifted.length} full-access role(s) to equal full access (${FULL_ACCESS_ACTIONS.length} name(s)); re-read from disk after write — 0 drift, 0 off-by-default names, 0 integrity finding(s).`);
})();
// Drift check (CFG-1): after migrations, WARN if the live roles still diverge from DEFAULT_ROLES (the
// code source of truth). MOST OF WHAT IT HAS HISTORICALLY REPORTED was the unknown-capability carry
// described in UID 1528 directly above — `admin.actions`, `ceo.actions` and seven more `.actions`
// entries, all of them the seven dead names. After that migration runs once, those entries stop
// appearing and what remains is real drift worth reading.
// code source of truth) — so role config can never drift silently again. Read-only: it warns, never
// mutates, and roles.json stays authoritative when present.
//
// CUSTOM POSITIONS ARE EXEMT FROM *THIS* CHECK, AND HERE IS WHAT COVERS THEM INSTEAD (UID 1548).
// The exemption is right for what this function does: it diffs each position against its DEFAULT_ROLES
// counterpart, and a custom position has none — comparing one to a seed it never had would report every
// custom position as drift forever, which is noise, not signal.
//
// But "exempt from the seed diff" had silently become "exempt from everything", and that was a real
// hole: a custom position holding `runFirmWideJobs` without `createEngagement` reaches scanClosings()
// through runOverdueScan while POST /closings/scan refuses it, and NOTHING reported it — measured, not
// argued. That case is now covered by roleStoreIntegrityFindings() above, which reads the store from
// disk and inspects EVERY position, custom included, on every boot. The two checks divide the space:
// this one asks "does a built-in still match the code?", that one asks "is the store self-consistent,
// whoever wrote it?".
(function warnRoleDrift() {
  const byKey = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.key, r]));
  const norm = (a) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a);
  const fields = ["label", "rank", "reviewer", "canAssign", "locked", "protected", "allowedPages", "actions"];
  const drifts = [];
  for (const r of roles) {
    if (r.isCustom) continue;
    if (r.positionOf && typeof r.positionOf === "object") continue;   // role split: position rows have no default
    const d = byKey[r.key];
    if (!d) { drifts.push(`built-in '${r.key}' on disk but absent from DEFAULT_ROLES`); continue; }
    for (const f of fields) if (norm(d[f]) !== norm(r[f])) drifts.push(`${r.key}.${f}`);
  }
  for (const key of Object.keys(byKey)) if (!roles.some((r) => r.key === key)) drifts.push(`'${key}' in DEFAULT_ROLES but missing from roles.json`);
  if (drifts.length) console.warn(`[roles] DRIFT: roles.json diverges from DEFAULT_ROLES (${drifts.length}): ${drifts.join(", ")}`);
})();
function saveRoles() {
  // Trailing newline: roles.json is the one tracked config JSON (kept tracked by 6777acd) and its
  // committed form ends with one, so emitting it keeps the serializer consistent with that convention
  // and prevents a trailing-newline diff if a DATA_DIR is ever pointed at a tracked path. (Since T2,
  // ROLES_PATH resolves to DATA_DIR/tmpdir by default, so the tracked copy is already untouched on a
  // normal launch — this is serializer correctness, not the fix for a live symptom.)
  // Reports the outcome — see the same note on saveAccounts. TRUE on a confirmed write, FALSE on failure.
  try { return writeStoreFile(ROLES_PATH, roles, { trailingNewline: true }); }
  catch (err) { console.error("Failed to save roles:", err.message); return false; }
}
saveRoles();

// Task-completion approvals — when a non-approver marks a task done it waits here for a higher-up's sign-off.
const TASK_APPROVALS_PATH = path.join(DATA_DIR, "task-approvals.json");
let taskApprovals = [];
try { if (fs.existsSync(TASK_APPROVALS_PATH)) taskApprovals = JSON.parse(fs.readFileSync(TASK_APPROVALS_PATH, "utf8")) || []; } catch (err) { console.error("Failed to load task approvals:", err.message); }
// R-6 — NORMALIZE `source` ON LOAD, not only on write.
//
// `source` decides whether the separation-of-duties self-approval block is skipped, so it is an
// authority input. T1.6-b2 proved it cannot be forged from the request BODY; that is a different claim
// from "the stored value is trustworthy". This is a plain JSON store, every pre-T1.6-b entry predates
// the field entirely (so it reads as undefined), and AUD-T1-01 has just demonstrated that this codebase
// had an ungated route writing a JSON store — so "nothing can write this file" is not an assumption
// worth resting an SoD bypass on.
//
// Anything that is not exactly "client" becomes "staff", the RESTRICTIVE value: an unrecognized or
// hand-edited entry gets the full SoD block rather than the relaxation. A legacy entry is thereby
// treated as a staff submission, which is what it was.
{
  let coerced = 0;
  taskApprovals = (Array.isArray(taskApprovals) ? taskApprovals : []).map((a) => {
    if (!a || typeof a !== "object") return a;
    let row = a;
    if (row.source !== "client" && row.source !== "staff") { coerced++; row = { ...row, source: "staff" }; }
    // The evidence baseline gets the same treatment, for the same reason: it is an authority input stored
    // in a hand-editable JSON file. A malformed one is coerced to null — "unknown", which fails CLOSED at
    // sign-off — rather than trusted as stored, which would silently disable the withdrawal check. Note
    // the key's ABSENCE is preserved untouched: absent means "recorded before this shipped", and turning
    // that into null would make every legacy approval unapprovable.
    if ("evidenceAtSubmit" in row) {
      const b = row.evidenceAtSubmit;
      const ok = b && typeof b === "object" && !Array.isArray(b)
        && Number.isFinite(Number(b.msg)) && Number.isFinite(Number(b.att))
        && Number(b.msg) >= 0 && Number(b.att) >= 0;
      if (!ok && b !== null) { coerced++; row = { ...row, evidenceAtSubmit: null }; }
    }
    return row;
  });
  // Names BOTH fields, because this counter now covers both: an operator told only about `source` would
  // go and look at the wrong one.
  if (coerced) console.warn(`[approvals] normalised ${coerced} stored approval field(s): an unrecognised \`source\` becomes "staff" (full separation-of-duties applies), and a malformed \`evidenceAtSubmit\` becomes null (sign-off will ask for the evidence to be re-submitted).`);
}
function saveTaskApprovals() { try { writeStoreFile(TASK_APPROVALS_PATH, taskApprovals); } catch (err) { console.error("Failed to save task approvals:", err.message); } }
// Create-or-replace the pending approval for a task. `source` records WHO submitted it, and that decides
// how separation-of-duties reads the confirmation later (T1.6-b): a "client" submission is confirmed by
// the ASSIGNED staff member — the client did the work, so the assignee signing off is not approving their
// OWN work and the SoD self-approval block does not apply. A "staff" submission keeps the usual SoD path.
// THE ONE MUTATOR OF THE APPROVAL STORE (AUD-R6-F-3).
//
// The previous pass attached the obligation to record to clearTaskApproval and then asserted, in shipped
// source, that clearing without a ledger entry had become inexpressible. It had not:
// recordTaskApproval's replace-on-resubmit removed an existing row with a bare `filter`, outside that
// helper entirely, and recorded nothing about the baseline it overwrote. `source` decides an
// authorization outcome — measured, the same POST /approve-completion returns 200 while the row says
// "client" and 403 after an unrecorded resubmit rewrote it to "staff" — so that was an authority-bearing
// value destroyed by ordinary data entry with no record of what it had been. It was named BY NAME in
// AUD-R5-B-5's own Class section and was missing from the disclosure offered as complete.
//
// ROUTING IS NOT RECORDING. The obligation belongs to the WRITE OF THE STORE, not to a helper the write
// can bypass, so create, replace and clear all pass through here and the record is composed from the row
// read BEFORE the write. Stated as something a reader can check rather than as an impossibility, because
// an impossibility sentence over this exact helper is what the last round shipped and the audit
// falsified: `grep -nE '^\s*(let )?taskApprovals = ' server/index.js` returns THREE lines — the load,
// the boot-time normaliser, and the assignment in this function. The third is the only one a request can
// reach. If a fourth ever appears, that grep says so; a sentence claiming none can appear would not.
//
// ORDER (AUD-R6-F-15): the record is made durable FIRST. If the ledger write fails the store is left
// untouched and the caller is told, rather than being told the destruction succeeded while the record of
// it silently did not exist. "The destruction and the record are the same call" was true at the call
// level and false at the durable level, because saveAuditLog swallowed its own failure.
function mutateTaskApprovals(req, taskId, next, category, message) {
  const id = Number(taskId);
  const prior = taskApprovals.find((a) => Number(a.taskId) === id) || null;
  const facts = prior ? {
    clearedApproval: {
      // `submittedBy` is stored from the submitter's OWN request body on the staff path. It is not
      // attested, and a record that mixes attested and self-declared identity in one sentence is
      // evidence of neither. Bounded at ingress; marked here; rendered last wherever it is quoted.
      submittedBy: { value: String(prior.submittedBy || "unknown"), attested: false, origin: "request body at submit-completion" },
      source: String(prior.source || "unknown"),
      evidenceAtSubmit: prior.evidenceAtSubmit ?? null,
      submittedAt: prior.submittedAt || null,
      // Present only on a REPLACE, so a reader can tell a destruction that ended the row from one that
      // overwrote it, and can see which baseline took its place.
      ...(next ? { replacedBy: { source: String(next.source || "unknown"), submittedAt: next.submittedAt || null } } : {}),
    },
  } : null;
  const entry = appendAudit(req, category, typeof message === "function" ? message(facts) : message, facts);
  if (!entry.durable) {
    retractAudit(entry);
    const err = new Error("The approval could not be recorded, so the approval store was left unchanged.");
    err.code = "LEDGER_WRITE_FAILED";
    throw err;
  }
  taskApprovals = taskApprovals.filter((a) => Number(a.taskId) !== id);
  if (next) taskApprovals.push(next);
  saveTaskApprovals();
  return facts;
}

async function recordTaskApproval(req, { taskId, taskName, projectName, submittedBy, source }) {
  const id = Number(taskId);
  // The evidence AS IT STOOD AT SUBMISSION. approve-completion compares against this rather than against
  // an absolute threshold, so it can refuse the thing that actually matters — evidence WITHDRAWN between
  // submitting and signing off — without refusing a submission that never had a countable document.
  //
  // That distinction is the whole fix. An absolute check looked equivalent and was not: the portal's
  // written-update path posts the client's raw text, and taskMessageCount only counts messages carrying
  // the 📝 work-update marker, which only the staff panel adds. So a client update is born with zero
  // counted evidence, and an absolute check refused it FOREVER — on a requirement (REQ_EITHER) whose own
  // rule is that a message alone is enough. A baseline compares like with like.
  // THREE STATES, and they must stay distinguishable:
  //   {msg,att}  — captured. approve compares against it.
  //   null       — capture FAILED. approve fails closed: we cannot prove evidence was not withdrawn.
  //   key absent — recorded before this shipped. approve skips, which is the pre-workstream behaviour.
  // The first cut omitted the key on failure, making a failed capture byte-identical to a legacy record —
  // so a single broken count read silently disabled the control and nobody was told at either end.
  let evidenceAtSubmit;
  try {
    const [msg, att] = await Promise.all([taskMessageCount(id), taskAttachmentCount(id)]);
    evidenceAtSubmit = { msg, att };
  } catch (err) {
    console.error(`[approvals] could not capture the evidence baseline for task ${id} (${err.message}) — recording it as unknown, so sign-off will ask for it to be re-submitted rather than assume nothing was withdrawn.`);
    evidenceAtSubmit = null;
  }
  // BOUNDED AT INGRESS (AUD-R4-B-4). For a staff submission this string comes from the request body, so
  // an unbounded value here becomes an unbounded value in every record that later quotes it — which is
  // how a padded name evicted the facts of a reopen from the ledger message.
  const entry = { taskId: id, taskName: taskName || `#${id}`, projectName: projectName || "", submittedBy: boundCodePoints(sanitizeFreeNote(submittedBy) || "A team member", 80), submittedByAccountId: asPositiveId(req.account?.id), submittedAt: new Date().toISOString(), source: source === "client" ? "client" : "staff", evidenceAtSubmit };
  // The read, the record and the write are one call AFTER the await, so they cannot straddle it. They
  // used to: the filter ran before the evidence capture and the push after, so two concurrent
  // submissions for one task both filtered before either pushed, and `.find()` then read the earlier,
  // more permissive baseline.
  //
  // ONE entry, not two. The submit route used to append `submitted "X" for approval` itself, which is why
  // the replace could pass unrecorded: the route's own line was written whether or not a row had just
  // been destroyed, and it was byte-shaped exactly like a first submission either way. The line moves
  // here, where the prior row is known, so the count per route is unchanged at 1 and the entry now says
  // which it was. The two PORTAL submit paths wrote NO ledger entry at all before this; they do now.
  mutateTaskApprovals(req, id, entry, "approval", (facts) => (facts
    ? `re-submitted "${entry.taskName}" for approval, replacing a pending ${facts.clearedApproval.source} submission`
    : `submitted "${entry.taskName}" for approval`));
  return entry;
}
// Clearing is one of the three mutations, so it is the mutator with `next = null`. It keeps its own name
// because six routes read as what they do — clear the pending approval — and because the facts it
// returns are what a caller needs to tell "no approval existed" from "an approval was destroyed", the
// distinction a long free-text reason used to erase.
//
// `message` may be a function of the facts, because the reopen line quotes what it destroyed and cannot
// be composed before the destruction is known.
function clearTaskApproval(req, taskId, category, message) {
  return mutateTaskApprovals(req, taskId, null, category, message);
}

async function finalizeTaskComplete(taskId, actorId, note, authorPartnerId) {
  const [task] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["name"] });
  await executeOdoo("project.task", "write", [[taskId], { state: "1_done" }]);
  await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs({ body: note || "✅ Task marked complete." }, actorId, authorPartnerId));
  pushNotification({ type: "task_completed", taskId, message: `Task completed: ${notifName(task?.name || "#" + taskId)}` });
  return task;
}
function containsSecurityRank(value, seen = new Set()) {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  if (Object.prototype.hasOwnProperty.call(value, "securityRank")) return true;
  return Object.values(value).some((child) => containsSecurityRank(child, seen));
}
function sanitizeRolePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || containsSecurityRank(body)) return null;
  const hasActions = Object.prototype.hasOwnProperty.call(body, "actions");
  const hasCapabilities = Object.prototype.hasOwnProperty.call(body, "capabilities");
  if (hasActions === hasCapabilities) return null;
  const actions = validateCapabilityArray(hasActions ? body.actions : body.capabilities, { allowed: ASSIGNABLE_ACTIONS });
  if (!actions) return null;
  if (Object.prototype.hasOwnProperty.call(body, "allowedPages") && (!Array.isArray(body.allowedPages)
      || body.allowedPages.some((page) => typeof page !== "string" || !ALL_PAGES.includes(page))
      || new Set(body.allowedPages).size !== body.allowedPages.length)) return null;
  const allowedPages = Array.isArray(body.allowedPages) ? [...body.allowedPages] : [];
  return { allowedPages, actions, reviewer: Boolean(body?.reviewer), canAssign: Boolean(body?.canAssign) || actions.includes("assignEmployees"), capabilitySchemaVersion: 1 };
}
function slugifyRoleKey(label) {
  const base = String(label || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "role";
  let key = base, n = 1;
  while (roles.some((r) => r.key === key)) { key = `${base}_${++n}`; }
  return key;
}
// What a stored row EFFECTIVELY grants the accounts that resolve through it. A position row, or a row already
// saved with the v1 schema, grants exactly its own list. A legacy row (no schema version) is unioned with a
// template at resolution time, so it grants its key's template plus its list — which is what the editor must
// show, and what it must send back, for an unchanged Save to change nothing.
function roleEffectiveActions(row) {
  const own = Array.isArray(row?.actions) ? row.actions.filter((key) => CAPABILITY_KEYS.includes(key)) : [];
  if ((row?.positionOf && typeof row.positionOf === "object") || row?.capabilitySchemaVersion === 1) return CAPABILITY_KEYS.filter((key) => own.includes(key));
  const template = ROLE_TEMPLATE_BY_KEY[LEGACY_ROLE_TEMPLATE[String(row?.key || "")] || String(row?.key || "")]?.capabilities || [];
  return CAPABILITY_KEYS.filter((key) => template.includes(key) || own.includes(key));
}
// The accounts whose capabilities come from this row: position rows by exact key, other rows the way the
// resolver finds them (role name or template key) for accounts that hold no position.
function accountsResolvingThrough(row) {
  if (row?.positionOf && typeof row.positionOf === "object") return accounts.filter((a) => a.positionKey === row.key);
  return accounts.filter((a) => !a.positionKey && (a.roleKey === row?.key || accountRoleTemplateKey(a) === row?.key));
}
app.get("/integrations/odoo/roles", (req, res) => {
  res.json({ source: "server", roles: roles.map((row) => ({ ...row, effectiveActions: roleEffectiveActions(row) })), roleTemplates: ROLE_TEMPLATES, capabilities: CAPABILITIES });
});

// UID 1726 — durable, immutable monthly-closing sign-off. The capability and stable Project Manager
// assignment are independent requirements; company membership is checked before either project fact.
app.get("/integrations/odoo/closing-signoffs", (req, res) => {
  const companyId = Number(req.account?.companyId);
  const rows = closingSignoffs.filter((row) => (req.account?.roleKey === "admin" || Number(row.companyId) === companyId)
    && (accountCan(req.account, "firmWideAccess") || Number(row.projectManagerAccountId) === Number(req.account?.id) || Number(row.signerAccountId) === Number(req.account?.id)));
  res.json({ source: "server", closings: rows });
});

app.post("/integrations/odoo/closing-signoffs", async (req, res) => {
  if (!accountCan(req.account, "signoffMonthlyClosing")) { res.status(403).json({ error: "You do not have permission to sign off monthly closings." }); return; }
  const projectId = Number(req.body?.projectId); const milestoneId = Number(req.body?.milestoneId);
  const companyId = Number(req.body?.companyId); const clientId = Number(req.body?.clientId);
  const period = String(req.body?.period || ""); const answers = Array.isArray(req.body?.answers) ? req.body.answers.map((value) => String(value || "").trim()) : [];
  if (![projectId, milestoneId, companyId, clientId].every((value) => Number.isSafeInteger(value) && value > 0) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    res.status(400).json({ error: "Valid company, client, project, milestone and monthly period values are required." }); return;
  }
  if (req.account?.roleKey !== "admin" && !sameCompany(req.account, companyId)) { res.status(403).json({ error: "This closing belongs to another company." }); return; }
  if (closingPmAccountId(projectId, period, companyId) !== Number(req.account?.id)) { res.status(403).json({ error: "Only the assigned CRM Project Manager may sign off this closing." }); return; }
  if (answers.length !== 3 || answers.some((value) => !value)) { res.status(400).json({ error: "All three closing answers are required." }); return; }
  if (closingSignoffs.some((row) => Number(row.projectId) === projectId && row.period === period)) { res.status(409).json({ error: "This monthly closing has already been signed off." }); return; }
  try {
    const [project, milestone] = await Promise.all([
      executeOdoo("project.project", "read", [[projectId]], { fields: ["partner_id", "company_id"] }).then((rows) => rows[0]),
      executeOdoo("project.milestone", "read", [[milestoneId]], { fields: ["name", "project_id", "deadline"] }).then((rows) => rows[0]),
    ]);
    const actualCompany = Array.isArray(project?.company_id) ? Number(project.company_id[0]) : null;
    const actualClient = Array.isArray(project?.partner_id) ? Number(project.partner_id[0]) : null;
    const actualProject = Array.isArray(milestone?.project_id) ? Number(milestone.project_id[0]) : null;
    // Ticket 1866: the month the closing COVERS is in its name ("Aug 2026 — Monthly Closing"), as the tracker reads it.
    // The deadline's month is the NEXT month whenever the closing offset (7 days) carries it past month end.
    const namePeriod = closingPeriodOfMilestone(milestone?.name);
    if (actualCompany !== companyId || actualClient !== clientId || actualProject !== projectId || namePeriod !== period) {
      res.status(400).json({ error: "The closing does not match the exact project, company, client and period." }); return;
    }
  } catch (_) { res.status(502).json({ error: "The closing scope could not be verified." }); return; }
  const priorRows = closingSignoffs.map((row) => ({ ...row, answers: [...row.answers] })); const priorSeq = closingSignoffSeq;
  // Store rows remain ordinary mutable JSON values because the central persistence sink performs its
  // record-control normalization in place. Immutability is enforced by the API contract: there is no
  // update route for a submitted sign-off, and responses receive the already-copied answer array.
  const record = { id: ++closingSignoffSeq, companyId, clientId, projectId, milestoneId, period,
    projectManagerAccountId: Number(req.account.id), answers: [...answers], signerAccountId: Number(req.account.id),
    signedAt: new Date().toISOString(), auditRef: auditSeq + 1 };
  const ok = localMutationWithAudit(req, {
    storePath: CLOSINGS_PATH, nextValue: () => closingSignoffs,
    apply: () => { closingSignoffs = [...closingSignoffs, record]; },
    restore: () => { closingSignoffs = priorRows; closingSignoffSeq = priorSeq; },
    category: "closing", message: `signed monthly closing for project #${projectId}, period ${period}`,
    facts: { closingId: record.id, projectId, milestoneId, period, signerAccountId: record.signerAccountId },
  });
  if (!ok) { res.status(500).json({ error: "The closing was rolled back because its audit record could not be saved." }); return; }
  // Ticket 1866: the sign-off is announced to the Administrator and to the closing's Project Manager (audience
  // "closing": never a group). The signer IS that Project Manager (checked above). The sign-off is durable already,
  // so a notice that cannot be saved is logged, not rolled back.
  const signedEngagement = engagements.find((row) => Number(row?.projectId) === projectId);
  let notice = null;
  try {
    notice = pushNotification({ type: "closing_signed", audience: "closing", projectId, closingManagerAccountId: Number(req.account.id),
      dedupeKey: `closing_signed:${projectId}:${period}`,
      message: `✅ Monthly closing signed: ${notifName(`${signedEngagement?.clientName || `project #${projectId}`} — ${signedEngagement?.service || "closing"}`)}, ${ymLabel(period)}.` });
  } catch (err) { console.error(`closing sign-off #${record.id}: its notice failed: ${err.message}`); }
  if (!notice) console.error(`closing sign-off #${record.id}: its notice could not be saved (the sign-off stands).`);
  res.status(201).json({ source: "server", closing: record });
});
app.post("/integrations/odoo/roles", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (containsSecurityRank(req.body)) { res.status(400).json({ error: "Security rank is immutable." }); return; }
  const label = String(req.body?.label || "").trim();
  if (!label) { res.status(400).json({ error: "A position name is required." }); return; }
  const s = sanitizeRolePayload(req.body);
  if (!s) { res.status(400).json({ error: "Role capabilities must be an exact array of unique known capability names." }); return; }
  // Same class, one step removed: manageRoles is the capability that gates every role-writer, so a
  // holder who could mint ANOTHER manage-capable position could widen who may grant roles. Only an
  // admin defines a position that carries it.
  if (s.actions.includes("manageRoles") && req.account?.roleKey !== "admin") {
    res.status(403).json({ error: "Only an administrator can create a position that manages roles." }); return;
  }
  // Same reasoning for the off-by-default capabilities: minting a position that carries one is a grant.
  // A brand-new custom key is unknown to ROLE_RANK, so it resolves to the rank FLOOR and its holders
  // reach nobody — the grant is inert until an admin ranks it. The check is here anyway so the rule
  // reads the same at every grant site rather than relying on that subtlety.
  if (s.actions.some((a) => GRANTABLE_CAPABILITIES.includes(a)) && !canGrantCapabilities(req.account)) {
    res.status(403).json({ error: "You do not have permission to grant that capability." }); return;
  }
  // Creating a position is a grant of every capability on it: without this bound a manageRoles holder
  // could mint a position carrying a capability they lack and then assign someone (or themselves,
  // subject to roleGrantError) into it. A fresh key never matches the caller's own, so only the
  // "can't grant what you don't hold" half can fire here.
  const newRoleKey = slugifyRoleKey(label);
  const capError = roleActionGrantError(req.account, newRoleKey, s.actions, []);
  if (capError) { res.status(403).json({ error: capError }); return; }
  const role = { key: newRoleKey, label, rank: 99, ...s, locked: false, protected: false, isCustom: true };
  const priorRoles = roles.map((row) => ({ ...row, allowedPages: [...(row.allowedPages || [])], actions: [...(row.actions || [])] }));
  if (!localMutationWithAudit(req, { storePath: ROLES_PATH, nextValue: () => roles,
    apply: () => { roles = [...roles, role]; }, restore: () => { roles = priorRoles; }, category: "role",
    message: `created position "${label}"`, facts: { roleKey: role.key, securityRank: role.rank, actions: [...role.actions] } })) {
    res.status(500).json({ error: "The position was rolled back because its role or audit record could not be saved." }); return;
  }
  res.json({ source: "server", role });
});
app.put("/integrations/odoo/roles/:key", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (containsSecurityRank(req.body)) { res.status(400).json({ error: "Security rank is immutable." }); return; }
  const role = roles.find((r) => r.key === req.params.key);
  if (!role) { res.status(404).json({ error: "Position not found." }); return; }
  if (role.locked) { res.status(403).json({ error: "Administrator and CEO positions are locked to full access." }); return; }
  const s = sanitizeRolePayload(req.body);
  if (!s) { res.status(400).json({ error: "Role capabilities must be an exact array of unique known capability names." }); return; }
  // THE UNCHANGED SAVE (role split). The editor opens on the row's EFFECTIVE set and sends it back. A save
  // that changes nothing writes nothing: no v1 stamp, no store write, no audit entry. It used to stamp v1 onto
  // the bare stored list and silently drop everything the template supplied (a Tax Associate 5 -> 1).
  const effectiveBefore = roleEffectiveActions(role);
  const sameSet = (x, y) => x.length === y.length && x.every((key) => y.includes(key));
  const nextLabel = typeof req.body?.label === "string" && req.body.label.trim() ? req.body.label.trim() : role.label;
  if (sameSet(s.actions, effectiveBefore) && nextLabel === role.label && sameSet(s.allowedPages, role.allowedPages || [])
      && s.reviewer === Boolean(role.reviewer) && s.canAssign === Boolean(role.canAssign || effectiveBefore.includes("assignEmployees"))) {
    res.json({ source: "server", role: { ...role, effectiveActions: effectiveBefore }, unchanged: true }); return;
  }
  // A legacy row still shared by positions with DIFFERENT templates has no single effective set: saving it
  // would change each of them differently. Their position rows are where they are edited now.
  const resolvingThrough = accountsResolvingThrough(role);
  if (!(role.positionOf && typeof role.positionOf === "object") && role.capabilitySchemaVersion !== 1) {
    const ownTemplate = LEGACY_ROLE_TEMPLATE[role.key] || role.key;
    const others = resolvingThrough.filter((a) => accountRoleTemplateKey(a) !== ownTemplate);
    if (others.length) {
      res.status(409).json({ error: `This stored row is shared by accounts on other templates (${others.map((a) => `#${a.id}`).join(", ")}); saving it would change them differently. Edit their positions instead.`, code: "ROLE_ROW_SHARED" }); return;
    }
  }
  // As in POST /roles: adding manageRoles to a position widens who may grant roles, so it is admin-only.
  // Removing it (or leaving it as-is) stays open to any manageRoles holder.
  if (s.actions.includes("manageRoles") && !(role.actions || []).includes("manageRoles") && req.account?.roleKey !== "admin") {
    res.status(403).json({ error: "Only an administrator can give a position the manage-roles capability." }); return;
  }
  // Granting an off-by-default capability to a POSITION is the per-role half of the grant model, and
  // obeys the same two bounds as the per-user half: only admin/leadership may grant, and only to a
  // position STRICTLY BELOW the granter's own rank — so leadership can equip manager/senior/employee
  // but never a peer, and never itself. Removing a capability is not a grant and stays open to any
  // manageRoles holder, matching how manageRoles removal already behaves above.
  const addedGrantables = s.actions.filter((a) => GRANTABLE_CAPABILITIES.includes(a) && !(role.actions || []).includes(a));
  if (addedGrantables.length) {
    if (!canGrantCapabilities(req.account)) { res.status(403).json({ error: "You do not have permission to grant that capability." }); return; }
    if (req.account?.roleKey !== "admin" && !isStrictlyBelow(req.account?.roleKey, role.key)) {
      res.status(403).json({ error: "You can only grant capabilities to positions below your own level." }); return;
    }
  }
  // The general bound, covering every capability the two rules above don't name — and the one that
  // closes the self-grant: a manageRoles holder editing its OWN position to add anything.
  const capError = roleActionGrantError(req.account, role.key, s.actions, role.actions);
  if (capError) { res.status(403).json({ error: capError }); return; }
  const priorRoles = roles.map((row) => ({ ...row, allowedPages: [...(row.allowedPages || [])], actions: [...(row.actions || [])] }));
  const nextRole = { ...role,
    label: nextLabel,
    allowedPages: s.allowedPages, actions: s.actions, capabilitySchemaVersion: 1, reviewer: s.reviewer, canAssign: s.canAssign };
  // The record states what the save did to ACCESS, and to whom: the effective set before and after, and the
  // accounts that resolve through this row. The stored-list diff alone logged "from == to" for a save that
  // stripped four capabilities from every Tax Associate.
  const effectiveAfter = roleEffectiveActions(nextRole);
  if (!localMutationWithAudit(req, { storePath: ROLES_PATH, nextValue: () => roles,
    apply: () => { roles = roles.map((row) => row === role ? nextRole : row); }, restore: () => { roles = priorRoles; }, category: "role",
    message: `updated permissions for position "${nextRole.label}" (${nextRole.allowedPages.length} pages, ${effectiveAfter.length} capabilities)`,
    facts: { roleKey: nextRole.key, securityRank: { from: role.rank, to: nextRole.rank }, actions: { from: role.actions || [], to: nextRole.actions },
      effective: { from: effectiveBefore, to: effectiveAfter, added: effectiveAfter.filter((k) => !effectiveBefore.includes(k)), removed: effectiveBefore.filter((k) => !effectiveAfter.includes(k)) },
      accountIds: resolvingThrough.map((a) => a.id) } })) {
    res.status(500).json({ error: "The position was rolled back because its role or audit record could not be saved." }); return;
  }
  res.json({ source: "server", role: { ...nextRole, effectiveActions: effectiveAfter } });
});
app.delete("/integrations/odoo/roles/:key", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  const role = roles.find((r) => r.key === req.params.key);
  if (!role) { res.json({ source: "server", ok: true }); return; }
  if (role.protected || role.locked) { res.status(403).json({ error: "Built-in positions cannot be deleted (only edited)." }); return; }
  const priorRoles = roles.map((row) => ({ ...row, allowedPages: [...(row.allowedPages || [])], actions: [...(row.actions || [])] }));
  if (!localMutationWithAudit(req, { storePath: ROLES_PATH, nextValue: () => roles,
    apply: () => { roles = roles.filter((row) => row.key !== req.params.key); }, restore: () => { roles = priorRoles; }, category: "role",
    message: `deleted position "${role.label}"`, facts: { roleKey: role.key, securityRank: role.rank } })) {
    res.status(500).json({ error: "The position deletion was rolled back because its role or audit record could not be saved." }); return;
  }
  res.json({ source: "server", ok: true });
});

// UID 1723 — account reconciliation is an authenticated application operation, never a filesystem
// privilege. Both preview and apply re-resolve the session account from the current account store and
// require the exact Administrator role plus its administrative capabilities. Caller-supplied actor
// fields are not part of the schema and cannot select the audit identity or token binding.
const RECONCILIATION_ROUTE = "/integrations/odoo/admin/account-reconciliation";
const RECONCILIATION_WORKBOOK_MAX_BYTES = 10 * 1024 * 1024;
function reconciliationAuthority(req, res) {
  const sessionAccountId = Number(req.session?.accountId);
  if (!Number.isSafeInteger(sessionAccountId) || sessionAccountId <= 0) {
    res.status(401).json({ error: "Not authenticated. Please sign in.", code: "UNAUTHENTICATED" });
    return { handled: true };
  }
  let storedAccounts; let storedRoles;
  try {
    storedAccounts = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, "utf8"));
    storedRoles = JSON.parse(fs.readFileSync(ROLES_PATH, "utf8"));
    if (!Array.isArray(storedAccounts) || !Array.isArray(storedRoles)) throw new Error("invalid authority store");
  } catch {
    res.status(503).json({ error: "Administrator authority cannot be verified right now.", code: "RECONCILIATION_AUTHORITY_UNAVAILABLE" });
    return { handled: true };
  }
  const account = storedAccounts.find((row) => Number(row?.id) === sessionAccountId);
  if (!account || account.status !== "active") {
    res.status(401).json({ error: "Not authenticated. Please sign in.", code: "UNAUTHENTICATED" });
    return { handled: true };
  }
  const exactAdministrator = account.roleKey === "admin"
    && accountRoleTemplateKey(account) === "administrator"
    && accountHasNamedCapabilityFromRoles(account, "manageMembers", storedRoles)
    && accountHasNamedCapabilityFromRoles(account, "manageRoles", storedRoles);
  if (!exactAdministrator) {
    res.status(403).json({ error: "Administrator authorization is required for account reconciliation.", code: "ADMIN_ONLY" });
    return { handled: true };
  }
  req.account = account;
  req.__reconciliationAdministratorId = sessionAccountId;
  return true;
}

function reconciliationRequest(req) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AccountReconciliationError("RECONCILIATION_REQUEST_INVALID", "The reconciliation request is invalid.", 400);
  }
  const mode = body.mode;
  const required = mode === "preview" ? ["mode", "workbookBase64"]
    : mode === "apply" ? ["mode", "workbookBase64", "previewToken", "confirmation"] : null;
  // `expectedPeople` is the one optional field: when the operator states how many people the roster
  // holds, the server checks the number instead of relying on someone reading the per-sheet counts.
  const optional = ["expectedPeople"];
  if (!required || required.some((key) => !Object.prototype.hasOwnProperty.call(body, key))
      || Object.keys(body).some((key) => !required.includes(key) && !optional.includes(key))) {
    throw new AccountReconciliationError("RECONCILIATION_REQUEST_INVALID",
      "Use the exact reconciliation request fields for preview or apply.", 400);
  }
  // Present means stated: a supplied field must be a positive JSON integer — null, "16", 0, 2.5 are refused.
  const expectedStated = Object.prototype.hasOwnProperty.call(body, "expectedPeople");
  const expectedPeople = expectedStated ? body.expectedPeople : null;
  if (expectedStated && (typeof expectedPeople !== "number" || !Number.isSafeInteger(expectedPeople) || expectedPeople <= 0)) {
    throw new AccountReconciliationError("RECONCILIATION_REQUEST_INVALID",
      "The expected number of people must be a positive whole number.", 400);
  }
  const encoded = body.workbookBase64;
  if (typeof encoded !== "string" || !encoded.length || /\s/.test(encoded)
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    throw new AccountReconciliationError("RECONCILIATION_WORKBOOK_INVALID", "The roster workbook encoding is invalid.", 400);
  }
  const workbookBytes = Buffer.from(encoded, "base64");
  if (!workbookBytes.length || workbookBytes.length > RECONCILIATION_WORKBOOK_MAX_BYTES
      || workbookBytes.toString("base64") !== encoded) {
    throw new AccountReconciliationError("RECONCILIATION_WORKBOOK_INVALID", "The roster workbook encoding is invalid.", 400);
  }
  const configuredCompanyId = (name) => {
    const raw = process.env[name];
    if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw)) return null;
    const value = Number(raw);
    return Number.isSafeInteger(value) ? value : null;
  };
  const companyIds = {
    kozman: configuredCompanyId("UID1723_KOZMAN_COMPANY_ID"),
    benchmark: configuredCompanyId("UID1723_BENCHMARK_COMPANY_ID"),
  };
  if (!companyIds.kozman || !companyIds.benchmark || companyIds.kozman === companyIds.benchmark) {
    throw new AccountReconciliationError("RECONCILIATION_COMPANY_IDS_UNAVAILABLE",
      "The reconciliation company mapping is unavailable.", 503);
  }
  if (mode === "apply" && body.confirmation !== APPLY_CONFIRMATION) {
    throw new AccountReconciliationError("RECONCILIATION_CONFIRMATION_REQUIRED",
      `Apply requires the exact ${APPLY_CONFIRMATION} confirmation.`, 400);
  }
  if (mode === "apply" && (typeof body.previewToken !== "string" || !body.previewToken)) {
    throw new AccountReconciliationError("RECONCILIATION_PREVIEW_REQUIRED",
      "A server-issued reconciliation preview token is required.", 400);
  }
  const sourceHash = crypto.createHash("sha256").update(workbookBytes).digest("hex");
  let desired; let skipped; let readCounts;
  try {
    ({ desired, skipped, readCounts } = desiredRosterAccounts(parseRosterWorkbookBytes(workbookBytes), companyIds));
  } catch (error) {
    // The reader's own refusals name what could not be read (empty, unreadable part, no header, no
    // company) — surface them; anything else stays the generic invalid-workbook refusal.
    if (error instanceof AccountReconciliationError) throw error;
    throw new AccountReconciliationError("RECONCILIATION_WORKBOOK_INVALID", "The roster workbook is invalid.", 400);
  }
  return { mode, desired, skipped, readCounts, expectedPeople, sourceHash, previewToken: mode === "apply" ? body.previewToken : null };
}

function safeReconciliationPlan(plan, skipped, readCounts = null, expectedPeople = null) {
  return {
    readCounts, expectedPeople,
    version: plan.version, planHash: plan.planHash, desiredCount: plan.desiredCount,
    matchedCount: plan.matchedCount, changedCount: plan.changedCount,
    unchangedCount: plan.unchangedCount, missingCount: plan.missingCount,
    legacyMigrationCount: plan.legacyMigrationCount, conflictCount: plan.conflictCount,
    matched: plan.matched.map(({ id, companyKey, classification, before, after }) => ({ id, companyKey, classification, before, after })),
    legacyMigrations: plan.legacyMigrations.map(({ id, companyKey, classification, before, after }) => ({ id, companyKey, classification, before, after })),
    missing: plan.missing.map(({ companyKey, companyId, name, position, roleTemplateKey }) => ({ companyKey, companyId, person: name, position, roleTemplateKey })),
    created: plan.created.map(({ id, companyId, roleTemplateKey }) => ({ id, companyId, roleTemplateKey })),
    conflicts: plan.conflicts, unlisted: plan.unlisted, skippedCount: skipped.length, skipped,
  };
}

app.post(RECONCILIATION_ROUTE, async (req, res) => {
  try {
    const input = reconciliationRequest(req);
    // Recheck after parsing and immediately before the preview ledger write or apply transaction.
    if (reconciliationAuthority(req, res) !== true) return;
    const authenticatedAccountId = Number(req.__reconciliationAdministratorId);
    if (input.mode === "preview") {
      const preview = createAccountReconciliationPreview({
        accountsPath: ACCOUNTS_PATH, rolesPath: ROLES_PATH, desired: input.desired,
        skipped: input.skipped, readCounts: input.readCounts, expectedPeople: input.expectedPeople,
        sourceHash: input.sourceHash, authenticatedAccountId,
      });
      res.json({ source: "server", mode: "preview", businessWrites: 0, odooCalls: 0,
        previewToken: preview.previewToken, previewExpiresAt: preview.previewExpiresAt,
        ...safeReconciliationPlan(preview.plan, input.skipped, input.readCounts, input.expectedPeople) });
      return;
    }
    const result = applyAccountReconciliation({
      accountsPath: ACCOUNTS_PATH, rolesPath: ROLES_PATH, auditPath: AUDIT_LOG_PATH,
      sessionDir: SESSION_DIR, desired: input.desired, skipped: input.skipped,
      readCounts: input.readCounts, expectedPeople: input.expectedPeople,
      sourceHash: input.sourceHash, previewToken: input.previewToken, authenticatedAccountId,
    });
    // The transaction writes canonical JSON. Refresh process memory only after its durable commit.
    accounts = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, "utf8"));
    // Never DOWN: the reconciliation transaction has already raised the persisted mark, and recomputing
    // from surviving rows alone is the reuse this fix exists to remove.
    accountSeq = Math.max(accountSeq, readAccountHighWater(),
      accounts.reduce((maximum, row) => Math.max(maximum, Number(row.id) || 0), 0));
    if (accountSeq > readAccountHighWater()) persistAccountHighWater(accountSeq);
    auditLog = JSON.parse(fs.readFileSync(AUDIT_LOG_PATH, "utf8"));
    auditSeq = auditLog.reduce((maximum, row) => Math.max(maximum, Number(row.id) || 0), 0);
    req.account = accounts.find((row) => Number(row.id) === authenticatedAccountId) || req.account;
    res.json({ source: "server", mode: "apply", ...safeReconciliationPlan(result, input.skipped, input.readCounts, input.expectedPeople),
      changedIds: result.changedIds, unchangedIds: result.unchangedIds,
      invalidatedSessions: result.invalidatedSessions, replaySafe: result.replaySafe });
  } catch (error) {
    const status = error instanceof AccountReconciliationError ? error.status : 500;
    const code = error instanceof AccountReconciliationError ? error.code : "RECONCILIATION_FAILED";
    const conflicts = error instanceof AccountReconciliationError && Array.isArray(error.details?.conflicts)
      ? error.details.conflicts : undefined;
    // A count refusal carries the per-sheet counts, so the operator sees WHERE the read fell short.
    const readCounts = error instanceof AccountReconciliationError && error.details?.readCounts ? error.details.readCounts : undefined;
    res.status(status).json({ error: error instanceof AccountReconciliationError ? error.message : "Account reconciliation could not be completed.",
      code, ...(conflicts ? { conflicts } : {}), ...(readCounts ? { readCounts } : {}) });
  }
});

// Assign employees to a task (manager action). Replaces the task's assignees.
app.patch("/integrations/odoo/tasks/:id/assign", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds.map(Number).filter(Number.isFinite) : [];
  if (!Number.isFinite(taskId)) {
    res.status(400).json({ error: "A valid task ID is required." });
    return;
  }
  // The comment above says "manager action", but nothing enforced it: any authenticated non-client
  // account could reassign ANY task to anyone. The client only ever shows Assign to
  // canAdminEditTasks || canAssignEmployees, and this is that same gate on the server — a UI that
  // hides a control is not authorization.
  if (!accountCan(req.account, "assignEmployees")) {
    res.status(403).json({ error: "You do not have permission to assign work to staff." });
    return;
  }
  // STAGE 2 — authority on top of the capability. The capability says "may assign work"; this says
  // "on which projects". Ordering matters and is deliberate: a caller WITHOUT assignEmployees is
  // refused on capability grounds above, one WITH it but who owns neither the project nor its client
  // is refused here on AUTHORITY grounds. Two different messages, two different reasons.
  if (await rejectUnlessMayEditTask(req, res, taskId)) return;
  try {
    await executeOdoo("project.task", "write", [[taskId], { user_ids: [[6, 0, userIds]] }]);
    for (const uid of userIds) {
      pushNotification({ type: "task_assigned", taskId, message: `You have been assigned to task #${taskId}.`, audience: "all" });
    }
    const [task] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["id", "name", "user_ids", "stage_id", "date_deadline", "priority", "project_id"] });
    res.json({ source: "Odoo", task: normalizeOdooTask(task) });
  } catch (error) {
    console.error("Odoo task assign failed:", error.message);
    res.status(502).json({ error: "Unable to assign task." });
  }
});

// Set the Project Owner (writes project.project.user_id) — the manager-assigned lead for a project (any level).
app.patch("/integrations/odoo/projects/:id/owner", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const projectId = Number(req.params.id);
  const userId = Number(req.body?.userId);
  if (!Number.isFinite(projectId)) { res.status(400).json({ error: "A valid project ID is required." }); return; }
  // This endpoint was ungated, and that defeated the separation-of-duties control in
  // approve-completion. That check exempts the PROJECT OWNER from the "you can't approve your own
  // work" rule, and it reads the owner from project.project.user_id — the exact field written here.
  // So an assignee blocked from approving could PATCH themselves in as owner and then approve: an
  // ungated writer of a security decision's own input. Gating a decision without gating what feeds
  // it is not a control. Same capability as /tasks/:id/assign and as the client's Owner dropdown
  // (canAssignEmployees || canAdminEditTasks), derived from the session, never from req.body.
  if (!accountCan(req.account, "assignEmployees")) {
    res.status(403).json({ error: "You do not have permission to change a project's owner." });
    return;
  }
  // STAGE 2. Per the model the MANAGER assigns the owner, so authority here is deliberately evaluated
  // against the project's CURRENT state — you may hand ownership away, but only for a project you
  // already own or whose client you manage. Note the direction this closes: without it, an
  // assignEmployees holder could write themselves into user_id on any project in the firm and thereby
  // MINT their own Stage 2 authority over it, plus the approve-completion owner exemption and Stage 1
  // visibility. The gate must be read before the write for exactly that reason.
  if (await rejectUnlessMayEditProject(req, res, projectId)) return;
  try {
    // THE INVARIANT THIS STAGE EXISTS FOR: this writes user_id (the OWNER) and must never touch
    // projectManagers. Assigning an owner used to erase the manager, because both lived in this one
    // column. If a future edit adds a managerId write here, the two concepts have re-merged and the
    // Stage 3 approval table becomes unbuildable again.
    await executeOdoo("project.project", "write", [[projectId], { user_id: Number.isFinite(userId) && userId ? userId : false }]);
    const [project] = await executeOdoo("project.project", "read", [[projectId]], { fields: ["id", "name", "user_id"] });
    res.json({ source: "Odoo", ok: true, id: projectId, userId: Array.isArray(project?.user_id) ? project.user_id[0] : null, owner: odooName(project?.user_id) });
  } catch (error) {
    console.error("Odoo project owner set failed:", error.message);
    res.status(502).json({ error: "Unable to set project owner." });
  }
});

// Gated completion — refuses unless the task has at least one message OR one attachment
app.post("/integrations/odoo/tasks/:id/complete", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) {
    res.status(400).json({ error: "A valid task ID is required." });
    return;
  }
  if (await rejectUnlessActorMayWriteTask(req, res, taskId)) return;
  // AUD-T1-04 (R-4) — direct completion is an APPROVAL, so it carries the approval capability.
  //
  // This route finalizes a task outright, bypassing submit→approve entirely, and had neither a
  // capability check nor a separation-of-duties check: the workflow was enforced only in the browser, so
  // any authenticated staff account could complete any task it could write. Pre-existing and unchanged
  // since main, so it says nothing about this workstream's regressions — but it sits inside the property
  // T1.6-b2 asserts, and leaving it open while claiming "the write gate equals the read gate" would make
  // the claim read wider than it is. The two gates below are the same pair approve-completion applies.
  if (!accountCan(req.account, "approveTaskCompletion")) {
    res.status(403).json({ error: "You do not have permission to complete a task without approval." });
    return;
  }
  {
    // Separation of duties, session-derived exactly as in approve-completion: an assignee cannot sign off
    // their own work unless they also own the project. Fails closed on an unresolved identity — if we
    // cannot establish who the actor is, we cannot prove they are not completing their own work.
    const actorUid = await odooUserIdForAccount(req.account);
    if (!Number.isFinite(actorUid)) {
      res.status(403).json({ error: "Your account isn't linked to an Odoo user, so we can't confirm you didn't work on this task. Ask an administrator to match your account email to your Odoo login." });
      return;
    }
    try {
      const [t] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["user_ids", "project_id"] });
      const assignees = (t?.user_ids || []).map(Number);
      let ownerId = null;
      if (Array.isArray(t?.project_id) && t.project_id[0]) {
        const [p] = await executeOdoo("project.project", "read", [[t.project_id[0]]], { fields: ["user_id"] });
        ownerId = Array.isArray(p?.user_id) ? Number(p.user_id[0]) : null;
      }
      if (assignees.includes(actorUid) && actorUid !== ownerId) {
        res.status(403).json({ error: "You can't complete a task you worked on — submit it for approval instead." });
        return;
      }
    } catch (_) {
      res.status(403).json({ error: "Unable to confirm who worked on this task." }); // fail closed
      return;
    }
  }
  try {
    const [msgCount, attCount] = await Promise.all([taskMessageCount(taskId), taskAttachmentCount(taskId)]);
    if (!evidenceSatisfied(msgCount, attCount)) {
      res.status(409).json({ error: evidenceGateError() });
      return;
    }

    // Mark the task done via its `state` field — keep it in its current stage (don't shuffle it
    // to the last column). The dashboard treats state 1_done/1_canceled as complete.
    // 1862: the completion note's author is the session's own Odoo user, never the body's actorId.
    await finalizeTaskComplete(taskId, await odooUserIdForAccount(req.account));
    // Clear any pending approval for this task (direct completion by an approver supersedes it) — and
    // record it, including whatever that approval carried. This path wrote nothing to the ledger before.
    clearTaskApproval(req, taskId, "task", `completed task #${taskId} directly`);
    res.json({ source: "Odoo", completed: true, id: taskId });
  } catch (error) {
    console.error("Odoo task complete failed:", error.message);
    res.status(502).json({ error: "Unable to complete task." });
  }
});

// Pending task-completion approvals (polled by the client).
// Pending approvals. This was `(_req, res)` — the caller was never consulted — so it served every
// pending approval firm-wide: task name, project name and who submitted it, a complete cross-client
// register. It reads a JSON STORE rather than Odoo, which is why a sweep of the Odoo fetchers does not
// surface it; it has to be scoped by resolving each entry's task back to its project.
//
// Stage 1 resolves at READ time (the approved choice) rather than storing projectId at submit time
// (:submit-completion), because that would touch a write path and Stage 1 is reads only. The resolve
// is batched into ONE Odoo read for the whole list, and the list is short by nature (pending items).
// Storing projectId at submit is the cleaner long-term shape and is logged as a follow-up.
app.get("/integrations/odoo/task-approvals", async (req, res) => {
  const scope = await requestScope(req);
  if (scope === "ALL") { res.json({ source: "server", approvals: taskApprovals }); return; }
  const ids = [...new Set(taskApprovals.map((a) => Number(a.taskId)).filter(Number.isFinite))];
  if (!ids.length) { res.json({ source: "server", approvals: [], scoped: "staff-visibility" }); return; }
  let projectByTask = new Map();
  try {
    const rows = await executeOdoo("project.task", "read", [ids], { fields: ["project_id"] });
    projectByTask = new Map(rows.map((r) => [Number(r.id), Array.isArray(r.project_id) ? Number(r.project_id[0]) : null]));
  } catch (err) {
    console.error("task-approvals scope resolve failed:", err.message);
    res.json({ source: "server", approvals: [], scoped: "staff-visibility" }); return; // fail closed
  }
  const approvals = taskApprovals.filter((a) => scopeAllows(scope, projectByTask.get(Number(a.taskId))))
    .filter((a) => accountCan(req.account, "approveTaskCompletion") || Number(a.submittedByAccountId) === Number(req.account?.id));
  res.json({ source: "server", approvals, scoped: "staff-visibility" });
});

// A non-approver submits a finished task for sign-off (evidence still required) — does NOT close the task.
app.post("/integrations/odoo/tasks/:id/submit-completion", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) { res.status(400).json({ error: "A valid task ID is required." }); return; }
  if (await rejectUnlessActorMayWriteTask(req, res, taskId)) return;
  try {
    const [msgCount, attCount] = await Promise.all([taskMessageCount(taskId), taskAttachmentCount(taskId)]);
    if (!evidenceSatisfied(msgCount, attCount)) { res.status(409).json({ error: evidenceGateError() }); return; }
    const [task] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["name", "project_id"] });
    const projectName = Array.isArray(task?.project_id) ? task.project_id[1] : "";
    // T1.6-b — submittedBy and source are SESSION-DERIVED for a client. A client can now reach this route
    // (the write gate lets them onto their own collection task), so trusting the body's submittedBy would
    // let them sign a staff name to the submission; and the entry must be tagged "client" so the confirming
    // staffer is not blocked by separation-of-duties. 1862: staff too — the name and the chatter author both come
    // from the session; the body's submittedBy and actorId are ignored for everyone.
    const isClient = req.account?.roleKey === "client";
    const submittedBy = String(req.account?.name || "").trim() || (isClient ? "The client" : "A team member");
    // AUD-R6-F-3: the ledger entry that used to be written HERE now comes out of recordTaskApproval,
    // where the row it replaced is still readable. Written by the route it could only ever say that a
    // submission happened; written by the mutation it says whether one was overwritten and what its
    // authority baseline had been. Still exactly one entry per call.
    const entry = await recordTaskApproval(req, { taskId, taskName: task?.name, projectName, submittedBy, source: isClient ? "client" : "staff" });
    await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs({ body: `🕓 Submitted for approval by ${submittedBy}.` }, isClient ? null : await odooUserIdForAccount(req.account)));
    pushNotification({ type: "approval_requested", taskId, audience: "managers", message: `Approval needed: "${notifName(entry.taskName)}" submitted by ${notifName(submittedBy)}` });
    res.json({ source: "server", submitted: true, approval: entry });
  } catch (error) {
    console.error("Submit for approval failed:", error.message);
    res.status(502).json({ error: "Unable to submit this task for approval." });
  }
});

// An approver signs off — finalizes the completion.
app.post("/integrations/odoo/tasks/:id/approve-completion", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) { res.status(400).json({ error: "A valid task ID is required." }); return; }
  // CAPABILITY — this endpoint previously had NO authority check whatsoever. Its only guard was the
  // self-approval test below, and that sat behind `if (Number.isFinite(actorId))` over a BODY field:
  // simply OMITTING actorId skipped it, so any authenticated staff account — an employee with no
  // approveTaskCompletion capability included — could sign off any task in the system.
  if (!accountCan(req.account, "approveTaskCompletion")) {
    res.status(403).json({ error: "You do not have permission to approve task completion." });
    return;
  }
  // STAGE 2 — approval is scoped to the projects the caller owns or manages. Before this, ANY
  // approveTaskCompletion holder who was not an assignee could sign off any task in the firm.
  // NOTE this is authority only; the separation-of-duties model below is untouched and remains Stage 3.
  if (await rejectUnlessMayEditTask(req, res, taskId)) return;
  try {
    // Separation of duties — a worker can't approve a task they were assigned to; the project owner or
    // a senior teammate must sign off. Resolved from the SESSION: it no longer compares against a
    // body-supplied id, which the assignee could simply omit (or set to someone else's) to walk
    // straight past their own self-approval block.
    //
    // FAILS CLOSED on an unresolved identity. This check was previously wrapped in
    // `if (Number.isFinite(actorUid))` — and an earlier revision of this very comment claimed it was
    // "unconditional", which was false. An approver whose account resolves to no Odoo user skipped
    // the check entirely. For a separation-of-duties control that is backwards: if we cannot
    // establish WHO the approver is, we cannot prove they are not approving their own work, so the
    // safe answer is to deny. The error is deliberately specific — an operator must be able to tell
    // "your account isn't linked" from "you lack the capability", because the fix differs.
    const actorUid = await odooUserIdForAccount(req.account);
    if (!Number.isFinite(actorUid)) {
      res.status(403).json({ error: "Your account isn't linked to an Odoo user, so we can't confirm you didn't work on this task. Ask an administrator to match your account email to your Odoo login." });
      return;
    }
    // THE EVIDENCE MUST NOT HAVE BEEN WITHDRAWN since it was submitted. Until documents could be deleted
    // the evidence could not vanish between submitting and signing off; now it can, so an approver must
    // not be able to confirm a task whose supporting document has since been removed. Blocking the
    // client's delete while an approval is pending closes the client-driven path; this closes the CLASS,
    // including a staff member deleting the file and then approving.
    //
    // It compares against the baseline captured AT SUBMISSION, not against an absolute threshold. The
    // first version used evidenceSatisfied() and looked equivalent — it was not, and it broke the
    // portal's main path: a client's written update carries no 📝 marker (only the staff panel adds one),
    // so taskMessageCount reads 0, and the submission was refused forever with a message blaming a
    // deletion that never happened. A decrease is the defect; a low count never was.
    //
    // No baseline (an approval recorded before this shipped, or one whose counts could not be read) means
    // we cannot establish a decrease, so we do not claim one — the check is skipped rather than guessing.
    // That deliberately leaves those approvals exactly as approvable as they were before this change.
    // WHAT THIS PROVES, exactly: that nothing was withdrawn NET, per counter. It does not prove the same
    // evidence is still there — staff deleting one document and uploading another leaves the counts equal
    // and passes. A count-based control cannot see substitution; saying so here so nobody reads more into
    // it than it carries.
    //
    // The per-counter comparison is deliberate, not incidental: comparing totals would let a lost document
    // be papered over by a gained message.
    //
    // RE-SUBMISSION RE-BASELINES, and that is intended — do not "fix" it. A fresh submission captures a
    // fresh baseline, so the end state of "staff deleted the file, client re-submitted with an update" is
    // indistinguishable from a plain written-update submission on a task that never had documents, which
    // the portal's main path requires to be approvable. It needs a staff deletion, and staff already hold
    // both delete and completion authority, so it grants nobody anything they lacked. Removing this
    // property re-breaks the written-update path.
    {
      const pendingEntry = taskApprovals.find((a) => Number(a.taskId) === taskId);
      if (!pendingEntry) {
        // No submission to compare against at all. There is no baseline and no submission context, so
        // this is a direct sign-off — hold it to the same bar /complete applies, rather than skipping the
        // evidence question entirely because the shape of the record happens to be missing.
        const [msgCount, attCount] = await Promise.all([taskMessageCount(taskId), taskAttachmentCount(taskId)]);
        if (!evidenceSatisfied(msgCount, attCount)) {
          // Why this says more than evidenceGateError() alone: taskMessageCount counts only messages
          // carrying the 📝 work-update marker, so a task can hold a client's written update and still
          // read as zero — and the likeliest way to reach this branch is a task completed from such an
          // update and then REOPENED, which clears the approval and leaves no baseline. Telling an
          // approver to add a message to a task that visibly has one sends them to argue with the client.
          // So: say WHY nothing counts, then name what will satisfy it.
          //
          // The "requirement-specific clause" this once claimed to restore did not exist — see the
          // evidence-gate block above. The clause is now one honest sentence naming two surfaces that
          // genuinely flip the predicate, which is what the reader needed in the first place.
          res.status(409).json({ error: `There's no recorded work update or document on this task to sign off against. ${evidenceGateError()} Or ask for it to be re-submitted, then approve.` });
          return;
        }
      } else if ("evidenceAtSubmit" in pendingEntry) {
        const base = pendingEntry.evidenceAtSubmit;
        const usable = base && Number.isFinite(Number(base.msg)) && Number.isFinite(Number(base.att))
          && Number(base.msg) >= 0 && Number(base.att) >= 0;
        if (!usable) {
          // Explicitly recorded as unknown (the capture failed), or stored malformed. Either way we cannot
          // establish that nothing was withdrawn, so we do not sign off claiming we did. Fails closed —
          // the same rule every other gate in this file follows, and the reason the key is written even
          // when it is null: an absent key means "legacy", and the two must not be confusable.
          res.status(409).json({ error: "We couldn't confirm the evidence this task was submitted with. Send it back so it can be re-supplied." });
          return;
        }
        const [msgCount, attCount] = await Promise.all([taskMessageCount(taskId), taskAttachmentCount(taskId)]);
        if (msgCount < Number(base.msg) || attCount < Number(base.att)) {
          res.status(409).json({ error: "Some of the evidence submitted with this task has been removed since. Send it back so it can be re-supplied." });
          return;
        }
      }
      // else: the key is absent — recorded before this shipped. We cannot establish a decrease, so we do
      // not claim one; the check is skipped and the approval behaves exactly as it did pre-workstream.
    }
    const [t] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["user_ids", "project_id"] });
    const assignees = (t?.user_ids || []).map(Number);
    let ownerId = null;
    if (Array.isArray(t?.project_id) && t.project_id[0]) { const [p] = await executeOdoo("project.project", "read", [[t.project_id[0]]], { fields: ["user_id"] }); ownerId = Array.isArray(p?.user_id) ? Number(p.user_id[0]) : null; }
    // T1.6-b — the SoD self-approval block applies to STAFF-submitted completions only. When the pending
    // approval was submitted by a CLIENT (evidence on their document request), the assigned staff member IS
    // the intended confirmer — the client did the work, so the staffer signing off is not approving their
    // OWN work. Without this, the very person the workflow routes the confirmation to (an assignee) would
    // be blocked from it: the single-owner deadlock. Capability and project scope (checked above) are
    // unchanged; only the assignee self-approval test is relaxed, and only for a client submission.
    const pending = taskApprovals.find((a) => a.taskId === taskId);
    const clientSubmitted = pending?.source === "client";
    // NO role exemption here, and none on /complete either — see the note at SoD above. A previous
    // revision of this comment claimed a firm-wide exemption "is applied HERE TOO"; that was left behind
    // by a fix that was reverted, and described a control that does not exist. The only relaxation is
    // the client-submitted one below (T1.6-b): the client did the work, so the assignee confirming it is
    // not approving their own.
    if (!clientSubmitted && assignees.includes(actorUid) && actorUid !== ownerId) { res.status(403).json({ error: "You can't approve a task you worked on — the project owner or a senior teammate must approve it." }); return; }
    // Attribution from the session too — approverName was written into the permanent chatter record
    // verbatim, letting a caller sign someone else's name to an approval.
    const approver = String(req.account?.name || "A reviewer");
    await finalizeTaskComplete(taskId, actorUid, `✅ Completion approved by ${approver}.`);
    const approved = taskApprovals.find((a) => a.taskId === taskId);
    clearTaskApproval(req, taskId, "approval", `approved completion of "${approved?.taskName || `task #${taskId}`}"`);
    res.json({ source: "server", approved: true, id: taskId });
  } catch (error) {
    console.error("Approve completion failed:", error.message);
    res.status(502).json({ error: "Unable to approve this task." });
  }
});

// R-4 (UID 1238) — an approver sends a PENDING task back for changes.
//
// It clears the pending approval, posts a chatter note and notifies. It writes NO task state: the task
// was never completed, so there is nothing to undo — see the reopen route below, which is the one that
// does move state, and only for a task that actually reached 1_done.
//
// The previous comment said this "reopens it". That described a task transition this handler has never
// performed, and reopen is a separate shipped route.
app.post("/integrations/odoo/tasks/:id/reject-completion", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) { res.status(400).json({ error: "A valid task ID is required." }); return; }
  // Same capability as approving, and for the same reason: this is the other half of one sign-off
  // decision. It was equally unguarded — any authenticated account could reopen a completed task and
  // sign the send-back with a name of its choosing. Hardening approve alone would have left the
  // workflow bypassable through its sibling, which is the exact mistake the /accounts fix made.
  if (!accountCan(req.account, "approveTaskCompletion")) {
    res.status(403).json({ error: "You do not have permission to review task completion." });
    return;
  }
  // STAGE 2 — the other half of one decision gets the same authority, for the same reason the
  // capability is shared: hardening approve alone would leave the workflow reachable through reject.
  if (await rejectUnlessMayEditTask(req, res, taskId)) return;
  try {
    const approver = String(req.account?.name || "A reviewer");
    const reason = sanitizeFreeNote(req.body?.reason); // R-3b — same treatment as reopen; same risk
    const rejected = taskApprovals.find((a) => a.taskId === taskId);
    clearTaskApproval(req, taskId, "approval", `sent "${rejected?.taskName || `task #${taskId}`}" back for changes${reason ? `: ${reason}` : ""}`);
    await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs({ body: `↩️ Sent back by ${approver}${reason ? `: ${reason}` : " — changes requested."}` }, await odooUserIdForAccount(req.account)));
    pushNotification({ type: "approval_rejected", taskId, audience: "all", message: `Task sent back by ${notifName(approver)}${reason ? `: ${reason}` : ""}` });
    res.json({ source: "server", rejected: true, id: taskId });
  } catch (error) {
    console.error("Reject completion failed:", error.message);
    res.status(502).json({ error: "Unable to send this task back." });
  }
});

// F3 — EDIT a task's scheduling fields. The "Admin edits" panel wrote to the browser's localStorage and
// nothing else: there was no task-update route at all, so every edit was a private per-browser overlay
// that no colleague saw and Odoo never learned about. This makes it real.
//
// AUTHORITY IS PER FIELD, because the fields are not the same kind of thing:
//  · deadline / priority — scheduling. Anyone with write authority on the task (actorTaskWriteDenial:
//    the project's owner/manager, or an assignee) may set them. That is what lets a MANAGER edit them.
//  · stage — NOT scheduling. A task's stage decides its PHASE, and the phase decides whether a client
//    may read and write the task at all (T1.4b). Moving a task between stages is therefore the same class
//    of act as editing the phase map, and carries the same authority: manageRoles. Handing it to everyone
//    who can reschedule would re-open AUD-T1-01 one field over — the escalation would just be per-task
//    instead of per-template.
app.patch("/integrations/odoo/tasks/:id", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) { res.status(400).json({ error: "A valid task ID is required." }); return; }
  const body = req.body || {};
  const values = {};
  if ("deadline" in body) {
    if (!accountCan(req.account, "editTaskDeadline")) { res.status(403).json({ error: "You do not have permission to edit task deadlines." }); return; }
    if (await rejectUnlessMayEditTask(req, res, taskId)) return;
    const d = String(body.deadline || "").trim();
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) { res.status(400).json({ error: "Deadline must be a YYYY-MM-DD date." }); return; }
    values.date_deadline = d || false; // false clears it in Odoo
  }
  if ("priority" in body) {
    if (!accountCan(req.account, "editTaskPriority") || await rejectUnlessMayEditTask(req, res, taskId)) {
      if (!res.headersSent) res.status(403).json({ error: "You do not have permission to edit task priority on this project." });
      return;
    }
    const p = String(body.priority ?? "").trim();
    if (!["0", "1"].includes(p)) { res.status(400).json({ error: "Priority must be 0 (normal) or 1 (high)." }); return; }
    values.priority = p;
  }
  let stageName = null;
  if ("stage" in body) {
    // R-22 - was manageRoles, the role-registry capability. A manager holding assignEmployees could
    // not move a task between stages, while anyone able to edit the role registry could.
    if (!accountCan(req.account, "assignEmployees") || await rejectUnlessMayEditTask(req, res, taskId)) {
      if (res.headersSent) return;
      res.status(403).json({ error: "You do not have permission to move a task between stages. You can still change its deadline and priority." });
      return;
    }
    stageName = String(body.stage || "").trim();
    if (!stageName) { res.status(400).json({ error: "A stage name is required." }); return; }
  }
  if (!Object.keys(values).length && stageName === null) { res.status(400).json({ error: "Nothing to update." }); return; }
  try {
    if (stageName !== null) {
      // Resolve within the task's OWN project — stage ids are per-project, so a name must never be
      // resolved globally (the mistake the phase model exists to prevent).
      const [t] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["project_id"] });
      const projectId = Array.isArray(t?.project_id) ? Number(t.project_id[0]) : null;
      if (!projectId) { res.status(409).json({ error: "That task has no project, so it cannot be moved between stages." }); return; }
      // OVER-REFUSE FIX: search on the write-path value (denyRecordControls), not the raw name. A stage
      // stored control-stripped could not be moved to BY ITS OWN NAME — a 404 on a stage visibly present
      // on the board. Same authority for the key as for the stored value.
      const found = await searchReadOdoo("project.task.type", [["name", "=", denyRecordControls(stageName)], ["project_ids", "in", [projectId]]], ["id"], { limit: 1 });
      if (!found.length) { res.status(404).json({ error: "That stage does not exist on this task's project." }); return; }
      values.stage_id = Number(found[0].id);
    }
    await executeOdoo("project.task", "write", [[taskId], values]);
    appendAudit(req, "task", `edited task #${taskId} (${Object.keys(values).join(", ")})`);
    const [updated] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["id", "name", "date_deadline", "priority", "stage_id", "state"] });
    res.json({ source: "Odoo", updated: true, task: updated || { id: taskId } });
  } catch (error) {
    console.error("Task edit failed:", error.message);
    res.status(502).json({ error: "Unable to save this change." });
  }
});

// F1 — REOPEN a completed task. Closes UID 1238: there was no way back.
//
// reject-completion is the sibling above, and it is NOT this: it sends back a task that is still PENDING
// approval, so the task never left "in progress" and no state has to be written. Once a task is actually
// 1_done — by direct completion or by an approval — nothing in the system could undo it. A completion
// made in error, or on the wrong task, was permanent.
//
// Same authority as approving and rejecting, deliberately: reopening reverses a sign-off, so it belongs
// to whoever could have made it. approveTaskCompletion + project scope, exactly as its two siblings. It
// is NOT in CLIENT_ALLOWED_ROUTES, so clientDefaultDeny refuses a client before the handler.
app.post("/integrations/odoo/tasks/:id/reopen", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) { res.status(400).json({ error: "A valid task ID is required." }); return; }
  if (!accountCan(req.account, "approveTaskCompletion")) {
    res.status(403).json({ error: "You do not have permission to reopen a completed task." });
    return;
  }
  if (await rejectUnlessMayEditTask(req, res, taskId)) return;
  try {
    const [task] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["name", "state"] });
    if (!task) { res.status(404).json({ error: "Task not found." }); return; }
    // Only a FINISHED task can be reopened. Saying so beats silently "succeeding" on a task that was
    // already open, which would leave the operator unsure whether anything happened.
    if (!["1_done", "1_canceled"].includes(String(task.state || ""))) {
      res.status(409).json({ error: "That task is already open." });
      return;
    }
    const reason = sanitizeFreeNote(req.body?.reason);
    const actor = String(req.account?.name || "A reviewer");
    // R-3c — RECORD WHAT THE REOPEN ERASES. Clearing the approval row is correct (a stale pending
    // sign-off must not resurface), but that row carries `source` and `evidenceAtSubmit`, and BOTH are
    // authority inputs read elsewhere: source decides whether separation of duties relaxes, and the
    // baseline decides whether evidence was withdrawn. Once cleared they are unreconstructable, and the
    // audit line said only that a reopen happened. It now says what was destroyed with it.
    await executeOdoo("project.task", "write", [[taskId], { state: "01_in_progress" }]);
    // The stage is deliberately NOT touched: completion never moved it (finalizeTaskComplete writes
    // `state` only, keeping the task in its column), so reopening has no stage to restore.
    await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs({ body: `🔄 Reopened by ${actor}${reason ? `: ${reason}` : "."}` }, await odooUserIdForAccount(req.account)));
    // A stale approval for a task that was completed directly would otherwise resurface the moment it is
    // reopened, showing a pending sign-off for work nobody just submitted. Cleared through the shared
    // helper, which is what guarantees the destruction is recorded rather than this route remembering to.
    pushNotification({ type: "task_reopened", taskId, audience: "all", message: `Task reopened by ${actor}: ${task.name || `#${taskId}`}` });
    // ORDER IS LOAD-BEARING. What the system asserts comes first; every caller-influenced string comes
    // last, where truncation eats it rather than the record of what this reopen destroyed. `submittedBy`
    // counts as caller-influenced — it is stored from the submitter's own request body on the staff path,
    // so it is bounded at ingress AND placed after the attested facts, not before them.
    // The message is a FUNCTION of the facts because it quotes what was destroyed, and so cannot be
    // composed before the destruction happens. That is why clearTaskApproval accepts one.
    clearTaskApproval(req, taskId, "approval", (facts) => {
      const c = facts?.clearedApproval;
      const clearedNote = c
        ? `cleared a pending approval (source ${c.source}, evidence at submit ${c.evidenceAtSubmit ? `msg ${c.evidenceAtSubmit.msg}/att ${c.evidenceAtSubmit.att}` : "not recorded"}, submitted by "${c.submittedBy.value}" [self-declared])`
        : "";
      return `reopened "${task.name || `task #${taskId}`}"${clearedNote ? ` — ${clearedNote}` : ""}${reason ? ` — reason: ${reason}` : ""}`;
    });
    res.json({ source: "server", reopened: true, id: taskId });
  } catch (error) {
    console.error("Reopen task failed:", error.message);
    res.status(502).json({ error: "Unable to reopen this task." });
  }
});

// Notifications feed (Workstream G) — polled by the client bell.
// Identity comes from the SESSION, never from the query string. This endpoint used to read ?role=
// and ?user= exactly as the browser supplied them, so ANY authenticated caller could read another
// audience's notifications by passing role=admin, or another person's @mentions by passing their
// name — a crafted URL, no dev tooling needed. Same class as the account-takeover work: reachability
// is not authorization, and a value the client controls cannot decide what the client may see.
//
// It also meant the DEV "View as" persona switch changed what the SERVER returned, not just what the
// browser rendered. Deriving from req.account makes that preview inert HERE in every environment —
// strictly better than disabling a path in production, because a production-only guard still leaves
// the mechanism live wherever the guard is off. The switcher stays a pure client-side re-render.
// This route LOOKED scoped, which is why it survived earlier reviews — but the axis was wrong. It
// filtered by audience/seniority and never by client or project, while the payloads carry cross-client
// identifiers ("Approval needed: <task> submitted by <person>", "Delivered: <service> for <client>").
// It is also polled every 60s, making it the closest thing to a push channel in the app.
//
// The audience rules below are kept (they answer "is this for someone in your position") and a PROJECT
// axis is layered on top for non-firm-wide callers: a notification survives only if it resolves to a
// project you can see, or it is addressed to you personally. Anything that resolves to no project at
// all is withheld from scoped roles rather than shown, because the message text is free prose and may
// name another client — the same fail-closed reasoning as the audit log.
// UID 1450 / R-31 — THE audience predicate, extracted so exactly one function answers "is this
// notification addressed to this caller". It was inline in the GET below; POST /notifications/read now
// needs the same question, and a second copy of an audience rule drifts — always permissively, on the
// evidence of every other duplicated authority on this project. The write gate IS the read gate.
// A row addressed by NAME rather than by account id: notifications written before the id existed, and
// @mentions whose name matched no account or more than one. The name is writable by any manageMembers
// holder, so the match is bounded exactly as the audit log's own-events fallback is — the caller reaches
// only rows written BEFORE they last took this name. Renaming into somebody else's mentions therefore
// reaches nothing, while a person who has never been renamed keeps every row addressed to them.
// One function, used by both readers: a second copy of an audience rule drifts, always permissively.
function addressedByLegacyName(n, account) {
  if (!n?.targetUser) return false;
  if (String(n.targetUser) !== String(account?.name || "")) return false;
  const renamedAt = Date.parse(account?.nameChangedAt || "");
  if (!Number.isFinite(renamedAt)) return true;
  // Written SINCE the caller took this name, for the reason given on the audit log's own-events bound:
  // a row that matches the current name but predates the rename was addressed to whoever held it then.
  return Date.parse(n.createdAt || "") >= renamedAt;
}
function notificationAddressedTo(n, account) {
  const role = String(account?.roleKey || "").toLowerCase();
  const owners = ["admin", "ceo", "coo", "cfo"];
  if (n.targetAccountId) return Number(n.targetAccountId) === Number(account?.id);
  if (n.targetUser) return addressedByLegacyName(n, account); // legacy personal notification, bounded
  // Role split: approval requests go to holders of receiveApprovalNotices, whatever the role is called.
  // Routing by role name is why a roster rename silently stopped the Operations Manager receiving them.
  if (n.type === "approval_requested") return accountCan(account, "receiveApprovalNotices");
  // Monthly closings: the Administrator, plus the Project Manager who signs that closing off when one was
  // found at write time. Never a group: a row naming nobody reaches the Administrator only.
  if (n.audience === "closing") {
    return isExactAdministrator(account) || (n.closingManagerAccountId != null && Number(n.closingManagerAccountId) === Number(account?.id));
  }
  if (n.audience === "all") return true;
  if (n.audience === "owners") return owners.includes(role);
  if (n.audience === "operations") return role === "operations" || owners.includes(role);
  // default "managers"
  return role === "manager" || owners.includes(role);
}
// 1888 — READ STATE IS PER PERSON: `readBy` maps account id (string) -> when that person marked the row read. One row
// often has several recipients (an approval request reaches every receiveApprovalNotices holder), so one person's
// read must not clear it for the others. The legacy boolean `read` is never written now and is left on disk as it
// was. It is honoured only where it is unambiguous, a row addressed to exactly one account (targetAccountId). On any
// other row a legacy read:true says somebody opened their bell, not who, so it reads UNREAD for every recipient.
// Reversible without a data change: the legacy flag is still on disk.
function notificationReadBy(n, account) {
  const id = asPositiveId(account?.id);
  if (!id) return false;   // not reachable from a route (requireAccount); stated so a null id never matches a null target
  if (n.readBy && Object.prototype.hasOwnProperty.call(n.readBy, String(id))) return true;
  return n.read === true && asPositiveId(n.targetAccountId) === id;
}
app.get("/integrations/odoo/notifications", async (req, res) => {
  const byAudience = notifications.filter((n) => notificationAddressedTo(n, req.account));
  const scope = await requestScope(req);
  let visible = byAudience;
  if (scope !== "ALL") {
    // Resolve taskId → project once for the whole list rather than per notification.
    const taskIds = [...new Set(byAudience.map((n) => Number(n.taskId)).filter(Number.isFinite))];
    let projectByTask = new Map();
    if (taskIds.length) {
      try {
        const rows = await executeOdoo("project.task", "read", [taskIds], { fields: ["project_id"] });
        projectByTask = new Map(rows.map((r) => [Number(r.id), Array.isArray(r.project_id) ? Number(r.project_id[0]) : null]));
      } catch (err) {
        console.error("notification scope resolve failed:", err.message);
        projectByTask = new Map(); // fail closed — unresolved ids simply will not match below
      }
    }
    visible = byAudience.filter((n) => {
      if (n.targetAccountId && Number(n.targetAccountId) === Number(req.account?.id)) return true;
      if (addressedByLegacyName(n, req.account)) return true; // legacy addressed row, same bound
      const pid = n.projectId ?? projectByTask.get(Number(n.taskId));
      return scopeAllows(scope, pid);
    });
  }
  // The unread COUNT is computed from the scoped list, not the raw one. A scoped list with an
  // unscoped count is its own leak — the badge would still report the firm's volume.
  // 1888: `read` is THIS caller's read state, and readBy (who read what, and when) is not sent. The client keeps
  // reading `n.read`, so it needs no change.
  const forCaller = (n) => { const { readBy: _readBy, ...row } = n; return { ...row, read: notificationReadBy(n, req.account) }; };
  res.json({ source: "server", notifications: visible.slice(0, 50).map(forCaller), unread: visible.filter((n) => !notificationReadBy(n, req.account)).length });
});

// UID 1450 / R-31 — OWNERSHIP-SCOPED, not capability-gated. Marking a notification read is not an
// authority over anyone; it is housekeeping on your own tray, so a capability would be the wrong shape.
//
// WHAT WAS WRONG: this route had no authorization of ANY kind, and `ids` is optional — so omitting it
// marked EVERY notification read for everybody, from any authenticated session including a
// zero-capability one. R-30 drove it and got 200.
//
// THE SCOPE IS THE READ SCOPE. A caller may only mark entries `notificationAddressedTo` says they can
// see, which is the same function GET /notifications filters with — so the two cannot disagree about
// whose tray this is.
//
// 1888: the flag is now PERSONAL. Marking records the caller in the row's readBy and touches nobody else's
// state (it used to set one shared boolean, so one recipient opening the bell cleared the row for all of them).
app.post("/integrations/odoo/notifications/read", (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
  const enforcedIds = req.__routeAuthorityNotificationIds;
  const me = String(asPositiveId(req.account?.id));
  const now = new Date().toISOString();
  const prior = [];   // [row, its readBy before this request], restored if the save fails
  let marked = 0, refused = 0;
  notifications.forEach((n) => {
    if (ids && !ids.includes(n.id)) return;              // not in the requested set
    if (enforcedIds && !enforcedIds.has(n.id)) { refused += 1; return; }
    if (!notificationAddressedTo(n, req.account)) { refused += 1; return; }
    if (notificationReadBy(n, req.account)) return;       // already read by this caller
    prior.push([n, n.readBy]);
    n.readBy = { ...(n.readBy || {}), [me]: now };
    marked += 1;
  });
  // R-32/1616: read state is part of the tray, so it persists with it. Only when something actually
  // changed — a request marking nothing read must not rewrite the file, or a polling client would
  // rewrite it on every tick. `marked` counts unread→read transitions, which is exactly that condition.
  // 1888: a failed save changes nothing and says so (it answered ok, and the rows came back unread after a restart).
  if (marked && !saveNotifications()) {
    for (const [n, readBy] of prior) n.readBy = readBy;
    res.status(500).json({ code: "SAVE_FAILED", error: "The read state could not be saved. Nothing was marked read; try again." });
    return;
  }
  // The count of entries withheld is returned rather than silently dropped: a caller asking for ids it
  // cannot see should be able to tell that from a no-op, and an operator reading the response should not
  // have to infer it. Not an error — asking is legitimate, answering with everything was not.
  res.json({ source: "server", ok: true, marked, withheld: refused });
});

// UID 1690 cleanup — a deliberately narrow operator path for controlled smoke-test residue.
// This is NOT a general data-admin endpoint: Administrator is the only role allowed, every subject
// must be named by an exact positive integer, wildcards are rejected, and deletion requires an explicit
// dry-run preview followed by confirm:true. The engagement guard also requires the orphan shape that
// the failed smoke-test setup produced, so a live client/project engagement cannot be repurposed here.
function exactCleanupId(value, label) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.includes("*") || !/^\d+$/.test(raw) || Number(raw) <= 0) {
    throw new Error(`${label} must be one exact positive integer; wildcard or broad cleanup is refused.`);
  }
  return Number(raw);
}
function exactCleanupIdList(value, label) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!raw.length || raw.some((x) => String(x).includes("*"))) {
    throw new Error(`${label} must contain exact positive integer IDs; wildcard or broad cleanup is refused.`);
  }
  const ids = raw.map((x) => exactCleanupId(x, label));
  if (new Set(ids).size !== ids.length) throw new Error(`${label} must not contain duplicate IDs.`);
  if (ids.length > 50) throw new Error(`${label} is limited to 50 exact IDs per operation.`);
  return ids;
}
function cleanupPlan(engagementId, notificationIds) {
  const engagement = engagements.find((e) => Number(e.id) === engagementId) || null;
  const selectedNotifications = notifications.filter((n) => notificationIds.includes(Number(n.id)));
  return { engagement, notifications: selectedNotifications };
}
const TEST_CLEANUP_PREVIEW_TTL_MS = Math.max(1000, Math.min(5 * 60 * 1000, Number(process.env.TEST_CLEANUP_PREVIEW_TTL_MS) || 60 * 1000));
const testCleanupPreviews = new Map();
function cleanupStateHash(plan) { return crypto.createHash("sha256").update(JSON.stringify(plan)).digest("hex"); }
function issueCleanupPreview(req, input, plan) {
  const token = crypto.randomBytes(32).toString("hex");
  testCleanupPreviews.set(token, { accountId: Number(req.account.id), accountName: String(req.account.name || ""),
    engagementId: input.engagementId, notificationIds: [...input.notificationIds], stateHash: cleanupStateHash(plan),
    expiresAt: Date.now() + TEST_CLEANUP_PREVIEW_TTL_MS, used: false });
  return token;
}
function cleanupPreviewResponse(req, input, plan) {
  return { source: "server", dryRun: true, previewToken: issueCleanupPreview(req, input, plan),
    previewExpiresAt: new Date(Date.now() + TEST_CLEANUP_PREVIEW_TTL_MS).toISOString(), engagementId: input.engagementId,
    notificationIds: input.notificationIds, engagement: plan.engagement, notifications: plan.notifications,
    engagementOrphan: Boolean(plan.engagement && plan.engagement.clientId == null && plan.engagement.projectId == null),
    exactMatchCount: (plan.engagement ? 1 : 0) + plan.notifications.length };
}
function rejectInvalidCleanupPreview(req, res, input, plan) {
  const token = String(req.body?.previewToken || "");
  if (!token) { res.status(400).json({ error: "A server-issued previewToken is required; run a dry-run first." }); return true; }
  const preview = testCleanupPreviews.get(token);
  if (!preview || preview.used) { res.status(409).json({ error: "The cleanup preview token is missing, unknown, or already used." }); return true; }
  if (Date.now() > preview.expiresAt) { testCleanupPreviews.delete(token); res.status(409).json({ error: "The cleanup preview token has expired; run a new dry-run." }); return true; }
  if (preview.accountId !== Number(req.account.id) || preview.accountName !== String(req.account.name || "") ||
      preview.engagementId !== input.engagementId || JSON.stringify(preview.notificationIds) !== JSON.stringify(input.notificationIds)) {
    res.status(409).json({ error: "The cleanup preview does not match this Administrator or these exact IDs." }); return true;
  }
  if (preview.stateHash !== cleanupStateHash(plan)) { res.status(409).json({ error: "The cleanup artifact state changed after preview; run a new dry-run." }); return true; }
  preview.used = true;
  return false;
}
function cleanupArtifactInput(req, res) {
  try {
    const source = req.method === "GET" ? req.query : req.body || {};
    const engagementId = exactCleanupId(source.engagementId, "engagementId");
    const notificationIds = exactCleanupIdList(source.notificationIds, "notificationIds");
    return { engagementId, notificationIds };
  } catch (error) {
    res.status(400).json({ error: error.message });
    return null;
  }
}
function requireAdministratorForTestCleanup(req, res, next) {
  if (req.account?.roleKey !== "admin") {
    res.status(403).json({ error: "Administrator authorization is required for controlled test cleanup.", code: "ADMIN_ONLY" });
    return;
  }
  next();
}
app.get("/integrations/odoo/admin/test-artifacts", requireAdministratorForTestCleanup, (req, res) => {
  const input = cleanupArtifactInput(req, res);
  if (!input) return;
  const plan = cleanupPlan(input.engagementId, input.notificationIds);
  res.json(cleanupPreviewResponse(req, input, plan));
});
app.delete("/integrations/odoo/admin/test-artifacts", requireAdministratorForTestCleanup, (req, res) => {
  const input = cleanupArtifactInput(req, res);
  if (!input) return;
  const dryRun = req.body?.dryRun !== false;
  const plan = cleanupPlan(input.engagementId, input.notificationIds);
  if (dryRun) {
    res.json(cleanupPreviewResponse(req, input, plan));
    return;
  }
  if (req.body?.confirm !== true) { res.status(400).json({ error: "Deletion requires confirm:true after the dry-run preview." }); return; }
  if (rejectInvalidCleanupPreview(req, res, input, plan)) return;
  if (plan.engagement && (plan.engagement.clientId != null || plan.engagement.projectId != null)) {
    res.status(409).json({ error: "Only orphaned engagements with no clientId and no projectId may be removed here." });
    return;
  }
  if (plan.notifications.length !== input.notificationIds.length) {
    res.status(404).json({ error: "Every requested notification ID must exist for exact cleanup." });
    return;
  }
  if (plan.notifications.some((n) => !String(n.message || "").includes("UID1690"))) {
    res.status(409).json({ error: "Only explicitly identified UID1690 controlled-test notifications may be removed here." });
    return;
  }
  if (plan.engagement) {
    engagements = engagements.filter((e) => Number(e.id) !== input.engagementId);
    saveEngagements();
    appendAudit(req, "test-cleanup", `removed controlled test engagement #${input.engagementId}`, { engagementId: input.engagementId });
  }
  const keptNotifications = notifications.filter((n) => !input.notificationIds.includes(Number(n.id)));
  notifications.splice(0, notifications.length, ...keptNotifications);
  saveNotifications();
  for (const id of input.notificationIds) {
    appendAudit(req, "test-cleanup", `removed controlled test notification #${id}`, { notificationId: id });
  }
  res.json({ source: "server", ok: true, dryRun: false, removed: { engagementId: plan.engagement ? input.engagementId : null, notificationIds: input.notificationIds } });
});

// Authorize an attachment download. Staff see everything; a client may only fetch a document that
// traces to THEIR OWN client. Caller→client linkage is name-based today (interim until T1 puts a
// clientId on the account), so we match the account's clientName EXACTLY (not substring — the
// portal's substring match is itself a cross-tenant hazard) against the attachment's task/project
// client, and FAIL CLOSED on any gap (no clientName, non-task attachment, missing partner, error).
// The client name an account is scoped to (interim: name-based until T1 puts a clientId on accounts).
// ── Caller → client scoping (T1 Ticket 1: clientId is now the key) ───────────────────────────
// clientId holds the client's Odoo COMPANY id (res.partner is_company, e.g. Nexora = 91). It is a
// DATA REFERENCE, never a credential: the contact authenticates against the dashboard (invite /
// scrypt / session) and Odoo is never consulted for auth. clientId only says WHICH company's data
// this login may see; the server then fetches that slice as the admin service account.
// clientId is now the SOLE scoping key. The transition-only clientName `.name` fallback that used to
// live in the helpers below has been REMOVED (#136): a client account with no clientId fails closed
// rather than matching on a person/display name — an operator-settable value was an exploitable-by-
// misconfig way to impersonate a company. Provisioning (T1.3) guarantees a clientId, so nothing is lost.
function callerClientRef(account) {
  const id = Number(account?.clientId);
  return { id: Number.isFinite(id) && id > 0 ? id : null };
}
// Odoo company name for a clientId. Needed because some records carry NO partner link (in this data
// crm.lead.partner_id is false), so those must be matched by name — but the name is derived FROM
// clientId, i.e. the company's own name, never the contact's display name. That is what removes the
// old "works only because the person is called Nexora" fragility.
const clientCompanyNameCache = new Map();   // clientId -> DISPLAY name, original case
// Display-cased company name for a clientId ("Nexora"). T1.2 ships this to the browser via
// publicAccount so the portal never guesses the client from the signed-in person's name.
async function clientCompanyDisplayName(clientId) {
  const id = Number(clientId);
  if (!Number.isFinite(id) || id <= 0) return null;
  if (clientCompanyNameCache.has(id)) return clientCompanyNameCache.get(id);
  try {
    const [p] = await executeOdoo("res.partner", "read", [[id]], { fields: ["name"] });
    const n = String(p?.name || "").trim();
    if (!n) return null;
    clientCompanyNameCache.set(id, n);   // cache successes only, so a transient error retries
    return n;
  } catch (_) { return null; }
}
// Lowercased form — the MATCHING key the T1.1 scoping helpers use. Contract unchanged (lowercase or
// null); only the caching/casing moved into clientCompanyDisplayName above.
async function clientCompanyName(clientId) {
  const n = await clientCompanyDisplayName(clientId);
  return n ? n.toLowerCase() : null;
}
// The name to match a partner-less record against: the company's name resolved FROM clientId. No
// clientId ⇒ null ⇒ the caller matches nothing (#136 removed the person-name fallback).
async function callerMatchName(me) {
  return me.id ? await clientCompanyName(me.id) : null;
}
// Normalise a partner to its commercial entity, so a contact-level partner still maps to its company.
async function partnerCompanyId(partnerId) {
  const pid = Number(partnerId);
  if (!Number.isFinite(pid) || pid <= 0) return null;
  try {
    const [p] = await executeOdoo("res.partner", "read", [[pid]], { fields: ["commercial_partner_id"] });
    const cp = Array.isArray(p?.commercial_partner_id) ? Number(p.commercial_partner_id[0]) : null;
    return Number.isFinite(cp) && cp > 0 ? cp : pid;
  } catch (_) { return null; }
}
// Does an owning-partner tuple [id, name] belong to the caller's client? clientId wins when present
// (and does NOT fall back to name — an id mismatch is a real mismatch). Fail closed on any gap.
async function ownerMatchesCaller(me, ownerTuple) {
  if (!Array.isArray(ownerTuple) || !ownerTuple[0]) return false;
  if (!me.id) return false; // #136: no clientId ⇒ no match (the person-name fallback is gone)
  const company = await partnerCompanyId(ownerTuple[0]);
  return company !== null && company === me.id;
}
// Does this caller own TASK :id? Staff yes; a client only if the task's (or its project's) partner
// is their own client. EXACT match — the portal's substring match is itself a cross-tenant hazard.
// Fail closed on every gap (no client identity, missing partner, RPC error).
async function callerMayAccessTask(account, taskId) {
  if (!account) return false;
  // STAGE 1: staff are no longer waved through. This line read `return true` for every non-client,
  // which made this helper and its two siblings a read-by-id ORACLE — any signed-in staff account
  // could pass an arbitrary id and pull back the task's chatter, a lead's thread, or a document's
  // bytes. Because they carried explicit 403s and Wave-2 comments they LOOKED gated, which is exactly
  // why they were the least likely place to be re-examined. Firm-wide roles still pass; everyone else
  // is now tested against their visible project set.
  if (account.roleKey !== "client") return callerMaySeeTask(account, taskId);
  const me = callerClientRef(account);
  if (!me.id || !Number.isFinite(Number(taskId))) return false; // no clientId → no client association → deny
  try {
    const [task] = await executeOdoo("project.task", "read", [[Number(taskId)]], { fields: ["partner_id", "project_id", "stage_id"] });
    // A client's ownership of a task is decided by the PROJECT's partner, and ONLY by it.
    //
    // This used to prefer the TASK's own partner_id and fall back to the project. Where the two disagree
    // that handed the task to the wrong tenant in BOTH directions: a task sitting in Beta's project but
    // tagged with Acme's partner was readable by Acme, and vice versa. Inert in today's data — Odoo has
    // project.task.partner_id = false on every row — but the field is settable, and an authority check
    // that is only correct because a field happens to be empty is not a check.
    //
    // Project-only is also the ONLY choice that agrees with GET /data, which scopes a client's task list
    // by their project ids. With task-level precedence, evidence and download could reach a task that
    // never appears in the caller's own portal payload — two gates disagreeing about what "yours" means,
    // which is how the next hole gets built. A task with no project is therefore unreachable for a client,
    // matching /data, where a project-less task never reaches a client either.
    let owner = null;
    if (Array.isArray(task?.project_id) && task.project_id[0]) {
      const [proj] = await executeOdoo("project.project", "read", [[task.project_id[0]]], { fields: ["partner_id"] });
      owner = Array.isArray(proj?.partner_id) && proj.partner_id[0] ? proj.partner_id : null;
    }
    // TENANT gate first, ALWAYS. A category grant must never be able to widen the clientId boundary.
    if (!(await ownerMatchesCaller(me, owner))) return false;
    // T1.6-a — CATEGORY gate, applied in the ONE helper both client-reachable task reads funnel through
    // (GET /tasks/:id/evidence and GET /attachments/:id/download), so neither route can be forgotten and
    // a future client-reachable task route inherits it. Previously these were gated on ownership ALONE,
    // which let a collection-only contact read the chatter of, and download the firm's draft attachments
    // from, INTERNAL tasks inside their own client's projects.
    // Only the client's own collection-phase work is reachable: an internal (or unresolved) stage is the
    // firm's work, and the `progress` grant buys a timeline summary — never the work products in it.
    if (!portalCategoriesFor(account).includes("collection")) return false;
    return taskStagePhaseFrom(task) === "collection";
  } catch (_) {
    return false; // fail closed
  }
}
async function callerMayDownloadAttachment(account, resModel, resId, attachmentId) {
  if (!account) return false;
  if (account.roleKey !== "client") {
    // Stage 1 — see callerMayAccessTask. A non-task attachment cannot be resolved to a project, so it
    // is scopable only for firm-wide roles; everyone else fails closed rather than downloading bytes
    // whose ownership we cannot establish.
    if (resModel !== "project.task") return isFirmWideRole(account);
    return callerMaySeeTask(account, resId);
  }
  if (resModel !== "project.task") return false; // only task docs are client-scopable → fail closed
  if (!(await callerMayAccessTask(account, resId))) return false;
  // AUD-T1-02 (R-2) — THE SECOND GATE. This route takes a bare attachment id and resolves res_id itself,
  // so it is reachable WITHOUT the listing: fixing fetchTaskAttachments alone would still serve the bytes
  // to anyone who knows or guesses the id. A file the firm attached to an INTERNAL note is not the
  // client's to have, even on a task they legitimately own.
  //
  // R-11 R-2 — this becomes an ALLOWLIST for the same reason the listing did. It asked
  // `!withheld.has(id)`, and an attachment with no parent message was never in the withheld set, so it
  // downloaded successfully despite never having been shared. It now requires POSITIVE membership.
  // The two gates are independent by construction: each calls sharedAttachmentIdsForTask itself, so
  // disabling one does not weaken the other.
  const shared = await sharedAttachmentIdsForTask(resId);
  return shared.has(Number(attachmentId));
}

// F2 — DELETE an uploaded document. There was no way to remove one at all: a mis-uploaded file was
// permanent, and on a client's collection task it stayed as evidence for a request they had not actually
// satisfied.
//
// Two authorities, because "delete" means different things to the two callers:
//  · STAFF — write authority on the owning task (actorTaskWriteDenial, the same gate that governs every
//    other task mutation) may remove any attachment on it.
//  · CLIENT — may remove only a file THEY uploaded, and only while the task is still open. After sign-off
//    the file is the evidence the completion rests on; letting it be withdrawn afterwards would let the
//    record disagree with the decision made from it. "Theirs" is decided by the attachment's AUTHOR
//    partner, not by anything the request says.
//
// R-1 invariant 1 — DELETING EVIDENCE REQUIRES A CAPABILITY, NOT MERELY ASSIGNMENT.
//
// The staff arm used actorTaskWriteDenial, which admits a caller by EITHER route: the `assignEmployees`
// capability plus authority over the task's project, OR simply being on the task's assignee list. The
// second route is right for doing the work and wrong for destroying the evidence of it — a zero-capability
// employee, added as an assignee, could permanently remove a document, including from a completed task.
// Assignment is a work-routing fact, not an authority grant.
//
// So this requires the FIRST route only, and both halves of it. It deliberately does not reuse
// actorTaskWriteDenial: that helper's contract is "may this person do the work", and quietly narrowing it
// would change every other task-write route with it.
//
// Returns true when the request was refused (and has been answered).
async function rejectUnlessMayDeleteEvidence(req, res, taskId) {
  if (!accountCan(req.account, "assignEmployees")) {
    res.status(403).json({ error: "You do not have permission to remove a document from a task. Being assigned the work is not enough." });
    return true;
  }
  // Project authority, and the same helper the rest of Stage 2 uses. It catches its own errors and
  // returns false, so an unreadable project denies rather than admits — the G-2 direction.
  if (!(await callerMayEditTask(req, taskId))) {
    res.status(403).json({ error: AUTHORITY_ERROR });
    return true;
  }
  return false;
}

// R-11 R-2 — SHARE / UNSHARE a task document with the client. The action that makes the allowlist
// operable: without it, staff have no way to put a file on the list except by attaching it to a chatter
// comment, which is indistinguishable in Odoo's UI from attaching it to an internal note.
//
// Authority is task-write, the same gate that governs every other mutation on the task — sharing a
// document is a change to what the client sees, so it belongs to whoever may change the task.
//
// Clients cannot call it. A client sharing a file with themselves is meaningless, and a client sharing
// one with ANOTHER client would be the leak this ticket closes, arriving through the fix.
app.post("/integrations/odoo/attachments/:id/share", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  if (req.account?.roleKey === "client") { res.status(403).json({ error: "Not available for client accounts." }); return; }
  const attId = Number(req.params.id);
  if (!Number.isFinite(attId) || attId <= 0) { res.status(400).json({ error: "A valid attachment id is required." }); return; }
  const share = req.body?.shared !== false;   // default: share. `{ shared: false }` withdraws it.
  try {
    const [meta] = await executeOdoo("ir.attachment", "read", [[attId]], { fields: ["id", "name", "res_model", "res_id", "description"] });
    if (!meta) { res.status(404).json({ error: "That document was not found." }); return; }
    if (meta.res_model !== "project.task") { res.status(400).json({ error: "Only task documents can be shared with a client." }); return; }
    const taskId = Number(meta.res_id);
    if (await rejectUnlessActorMayWriteTask(req, res, taskId)) return;
    const current = String(meta.description || "");
    // A CLIENT'S OWN UPLOAD IS NOT STAFF'S TO WITHDRAW. It is already visible to them by the first limb,
    // and stripping the marker would also break the delete gate, which reads the same stamp to decide
    // whose file it is.
    if (current.includes("[[KZUP|client:")) { res.status(409).json({ error: "That document was uploaded by the client and is already visible to them." }); return; }
    const without = current.split(STAFF_SHARE_PREFIX)[0].trim();
    const next = share ? `${without}${without ? " " : ""}${staffShareMarker(req.account?.id)}` : without;
    await executeOdoo("ir.attachment", "write", [[attId], { description: next }]);
    appendAudit(req, "task", `${share ? "shared" : "unshared"} document "${meta.name || attId}" ${share ? "with" : "from"} the client on task #${taskId}`);
    res.json({ source: "Odoo", id: attId, taskId, shared: share });
  } catch (error) {
    console.error("Share attachment failed:", error.message);
    res.status(502).json({ error: "Unable to change sharing for this document." });
  }
});

// Deleting evidence is destructive, so it is written to the audit ledger AND announced in the task's own
// chatter — the deletion is visible in the same place the upload was.
app.delete("/integrations/odoo/attachments/:id", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  const attId = Number(req.params.id);
  if (!Number.isFinite(attId)) { res.status(400).json({ error: "A valid attachment ID is required." }); return; }
  const isClient = req.account?.roleKey === "client";
  try {
    const [meta] = await executeOdoo("ir.attachment", "read", [[attId]], { fields: ["name", "res_model", "res_id", "create_uid", "description"] });
    if (!meta) { res.status(404).json({ error: "Attachment not found." }); return; }
    // Only task documents are in scope for either caller — a non-task attachment cannot be resolved to a
    // project, so there is no authority to derive. Fail closed rather than guess.
    if (String(meta.res_model || "") !== "project.task") {
      res.status(403).json({ error: "You are not authorized to delete this document." });
      return;
    }
    const taskId = Number(meta.res_id);
    if (isClient) {
      // The SAME gate the read path uses (ownership by project + collection phase + collection grant), so
      // a client can never reach a document on a task they cannot see. Reusing it means the two cannot
      // drift, which is the property this workstream kept having to re-establish.
      if (!(await callerMayAccessTask(req.account, taskId))) {
        res.status(403).json({ error: CLIENT_TASK_WRITE_ERROR });
        return;
      }
    } else if (await rejectUnlessMayDeleteEvidence(req, res, taskId)) return;

    // ── SHARED STATE RULES — R-1 invariant 2 ────────────────────────────────────────────────────────
    // Both of these used to live inside the client branch, so a staff caller could remove evidence from a
    // task that was already signed off, or one sitting in someone's approval queue. They are the same two
    // facts for either caller: once a decision rests on a document, or is about to, removing it lets the
    // record disagree with the decision. Ported here rather than reimplemented, so the arms cannot drift.
    if (taskApprovals.some((a) => Number(a.taskId) === taskId)) {
      res.status(409).json({ error: isClient
        ? "This request is with your Kozman team for confirmation, so its documents can't be removed right now. Send us an update if something needs changing."
        : "This task is awaiting sign-off, so its evidence can't be removed. Send it back for changes first if it needs to." });
      return;
    }
    {
      // AUD-R4-F-8 — THE DENY SET IS THE COMPLEMENT OF AN ALLOW-LIST, not a list of bad values.
      //
      // This gate used to read: resolve the state, then refuse if it is one of two terminal values. The
      // comment above the catch claimed "cannot establish the state ⇒ deny", and for a THROWN read that
      // was true. But `String(task?.state ?? "")` turns three other failures into `""` — the row absent,
      // the `state` field absent, and `state: false` — and `""` is not in a deny list, so all three
      // ARCHIVED THE DOCUMENT and returned 200. One of four failure modes denied; the comment asserted
      // all four did. A comparison is not a gate unless the failure of its inputs lands on the deny side,
      // which is the invariant this workstream has now broken three separate times.
      //
      // Inverted: deletion proceeds only on a state positively established as OPEN. Absent row, absent
      // field, false, null, "" and any value we do not recognise all land on deny, by construction.
      let state;
      let readFailed = false;
      try {
        const [task] = await executeOdoo("project.task", "read", [[taskId]], { fields: ["state"] });
        // `null` means "not established" and is deliberately distinct from a state we simply do not
        // recognise — the two produce different messages, because they are different facts.
        state = task && typeof task === "object" && "state" in task && task.state ? String(task.state) : null;
      } catch (_) {
        state = null;
        readFailed = true;
      }
      if (!isOpenTaskState(state)) {
        const terminal = state !== null && CLOSED_TASK_STATES.has(state);
        res.status(409).json({
          error: terminal
            ? (isClient
              ? "This request has been confirmed, so its documents can no longer be removed. Send us an update if something needs changing."
              : "This task is complete, so its evidence can no longer be removed. Reopen the task first if it genuinely needs to change.")
            : "We couldn't confirm this task's status, so the document was not removed. Please try again.",
        });
        if (!readFailed && state === null) {
          console.error(`[attachments] refused a delete on task ${taskId}: the task read returned no usable state. Denying, because an unestablished state cannot establish that the evidence is not load-bearing.`);
        }
        return;
      }
    }

    if (isClient) {
      // ...and only their OWN file, decided by a marker RECORDED AT UPLOAD (see CLIENT_UPLOAD_MARKER).
      // It cannot be inferred: every write goes through the one shared Odoo API account, so create_uid is
      // identical for a client's upload and the firm's, and "referenced by no message" would also match a
      // staff file attached without a note. Authority reads a recorded fact, never a guess.
      //
      // Files uploaded before this shipped carry no marker and are therefore not deletable by the client
      // — fail closed, and the firm can still remove them.
      // FAILS CLOSED, and the order matters. The first cut compared the stored description straight to
      // clientUploadMarker(await taskClientPartnerId(taskId)) — and when that read failed (a timeout, a
      // dropped session, the task vanishing) it returned null, the marker collapsed to "", and a firm
      // attachment's `description: false` ALSO stringifies to "". The two matched, and the gate handed
      // the client the firm's documents on a single transient RPC error. Every neighbouring gate in this
      // file denies on an unresolved identity; this one now does too: resolve first, refuse if empty.
      const marker = clientUploadMarker(await taskClientPartnerId(taskId));
      if (!marker) {
        console.error(`[portal] could not resolve the owning client for task ${taskId} — refusing the delete rather than guessing.`);
        res.status(403).json({ error: "We couldn't confirm who this document belongs to. Please try again." });
        return;
      }
      if (String(meta.description || "") !== marker) {
        res.status(403).json({ error: "You can only remove a document you uploaded yourself." });
        return;
      }
    }

    // R-1 invariant 4 — ARCHIVE, NOT UNLINK. `unlink` destroyed an audit practice's workpaper with no way
    // back; the codebase's own convention (DELETE /client-contacts/:id) prefers an archive. Odoo's
    // ir.attachment has no `active` field, so the archive is a DETACH: the row, its bytes and its name all
    // survive, and only its link to the task is cleared — which is exactly what every listing and the
    // download gate key on, so it stops being served everywhere at once. The marker records where it came
    // from, who removed it and when, so restoring it is a single write of the original res_id.
    const stamp = `[[KZARCH|task:${taskId}|by:${String(req.account?.name || "unknown").slice(0, 60)}|at:${new Date().toISOString()}]]`;
    await executeOdoo("ir.attachment", "write", [[attId], {
      res_id: 0,
      description: `${String(meta.description || "").trim()} ${stamp}`.trim(),
    }]);
    const who = String(req.account?.name || "").trim() || (isClient ? "The client" : "A teammate");
    try {
      await executeOdoo("project.task", "message_post", [[taskId]], await postKwargs(
        { body: `🗑️ Document removed by ${who}: ${meta.name || `#${attId}`}` },
        isClient ? null : await odooUserIdForAccount(req.account), // 1862
        isClient ? await taskClientPartnerId(taskId) : null,
      ));
    } catch (noteErr) { console.error("Attachment delete note failed (non-fatal):", noteErr.message); }
    appendAudit(req, "task", `archived document "${meta.name || `#${attId}`}" from task #${taskId}`);
    res.json({ source: "Odoo", deleted: true, archived: true, id: attId, attachments: await fetchTaskAttachments(taskId, { publicOnly: isClient }) });
  } catch (error) {
    console.error("Attachment delete failed:", error.message);
    res.status(502).json({ error: "Unable to delete this document." });
  }
});

// Download a stored attachment (decoded from ir.attachment.datas)
app.get("/integrations/odoo/attachments/:id/download", async (req, res) => {
  const attId = Number(req.params.id);
  if (!Number.isFinite(attId)) {
    res.status(400).json({ error: "A valid attachment ID is required." });
    return;
  }
  try {
    // Read metadata FIRST (never the bytes) so an unauthorized caller can't even load a foreign file.
    const [meta] = await executeOdoo("ir.attachment", "read", [[attId]], { fields: ["name", "mimetype", "res_model", "res_id"] });
    if (!meta) {
      res.status(404).json({ error: "Attachment not found." });
      return;
    }
    if (!(await callerMayDownloadAttachment(req.account, meta.res_model, meta.res_id, attId))) {
      res.status(403).json({ error: "You are not authorized to access this document." });
      return;
    }
    const [att] = await executeOdoo("ir.attachment", "read", [[attId]], { fields: ["datas"] });
    if (!att || !att.datas) {
      res.status(404).json({ error: "Attachment not found." });
      return;
    }
    const buffer = Buffer.from(att.datas, "base64");
    res.setHeader("Content-Type", meta.mimetype || "application/octet-stream");
    res.setHeader("Content-Disposition", contentDispositionAttachment(meta.name));
    res.send(buffer);
  } catch (error) {
    console.error("Odoo attachment download failed:", error.message);
    res.status(502).json({ error: "Unable to download attachment." });
  }
});

// ── Client portal invitation (Workstream F) — BUILD ONLY, never sends email ──
function generateTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let pwd = "";
  for (let i = 0; i < 10; i++) pwd += chars[Math.floor(Math.random() * chars.length)];
  return pwd + "!";
}

async function getPortalGroupId() {
  // Try the canonical xml-id reference first; fall through to a name search if unavailable.
  try {
    const ref = await executeOdoo("ir.model.data", "check_object_reference", ["base", "group_portal"]);
    if (Array.isArray(ref) && ref[1]) return ref[1];
  } catch (_) { /* fall through */ }
  try {
    const groups = await executeOdoo("res.groups", "search_read", [[["name", "ilike", "portal"]]], { fields: ["id"], limit: 1 });
    return groups[0]?.id || null;
  } catch (__) { return null; }
}

app.post("/integrations/odoo/portal/prepare", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  // R-14 (UID 1279) — capability gate. This mints a real res.users portal login. Provisioning an identity is member management.
  if (R14_DISABLED !== "gate" && !accountCan(req.account, "manageMembers")) { res.status(403).json({ error: "You do not have permission to prepare a client portal account." }); return; }
  const email = String(req.body?.email || "").trim();
  const clientName = String(req.body?.clientName || "Client").trim();
  const service = String(req.body?.service || "your engagement").trim();
  if (!email) {
    res.status(400).json({ error: "A client email is required to prepare a portal invitation." });
    return;
  }

  // No temporary password is generated here any more — see the response block below.
  let portalUser = null;
  let portalStatus = "draft_only";
  let portalError = null;
  try {
    // Reuse an existing user for this email if present. Search on the write-path value
    // (denyRecordControls) — res.users.login is stored control-stripped, so searching the raw email
    // could miss an existing login, fall through to create, and hit Odoo's unique-login constraint,
    // whose rejection was then swallowed into create_failed (a silent provisioning failure).
    const existing = await executeOdoo("res.users", "search_read", [[["login", "=", denyRecordControls(email)]]], { fields: ["id", "name"], limit: 1 });
    if (existing.length) {
      portalUser = existing[0];
      portalStatus = "existing_user";
    } else {
      const groupId = await getPortalGroupId();
      // Odoo 19 renamed the user↔group relation to `group_ids` (the old `groups_id` is rejected).
      // Try group_ids, then bare create, so we always end up with a usable portal/login.
      const attempts = [];
      if (groupId) attempts.push({ name: clientName, login: email, email, group_ids: [[6, 0, [groupId]]] });
      attempts.push({ name: clientName, login: email, email });
      for (const values of attempts) {
        try {
          const newId = await executeOdoo("res.users", "create", [values]);
          portalUser = { id: newId, name: clientName };
          portalStatus = values.group_ids ? "created" : "created_no_group";
          break;
        } catch (createErr) {
          console.error("Portal user create attempt failed:", createErr.message);
          portalStatus = "create_failed";
          portalError = createErr.message;
        }
      }
    }
  } catch (lookupErr) {
    console.error("Portal user lookup failed:", lookupErr.message);
    portalStatus = "lookup_failed";
    portalError = lookupErr.message;
  }

  // Do NOT hand back credentials and a rosy draft for an account that was never provisioned. A genuine
  // failure (every create attempt rejected, or the lookup itself failed) surfaces to the operator as a
  // failure — it used to return 200 with a password for a login that does not exist.
  if (!portalUser && (portalStatus === "create_failed" || portalStatus === "lookup_failed")) {
    res.status(502).json({ error: `Could not provision a portal login for ${email}: ${portalError || "unknown error"}.`, portalStatus });
    return;
  }

  const emailDraft = {
    to: email,
    subject: `Kozman & Co. — Your ${service} Progress Portal`,
    body: [
      `Dear ${clientName},`,
      ``,
      `Your ${service} engagement is now underway.`,
      `You can track progress and upload documents at:`,
      ``,
      `  http://144.21.58.183/my`,
      ``,
      `Login: ${email}`,
      `Password: set by us separately — this message never carries one.`,
      ``,
      `What you can do:`,
      `  ✅ View your project progress`,
      `  ✅ Upload requested documents`,
      `  ✅ See updates from our team`,
      ``,
      `For any questions contact us at:`,
      `benchmark@benchmark-consultancy.com`,
      ``,
      `Kozman & Co. — Audit & Advisory`
    ].join("\n")
  };

  // R-14 (UID 1279) — PROVISIONING IS AUDITED. This route mints a real res.users login and left no
  // ledger record of having done so. The entry names the actor from the session, and records the
  // outcome, because "created_no_group" and "create_failed" are different facts about a permanent
  // identity and a reviewer needs to tell them apart.
  appendAudit(req, "security", `prepared a client portal login for ${email} (${portalStatus})`,
    { portalPrepare: { email, portalStatus, portalUserId: portalUser?.id ?? null } });

  // R-14 (UID 1279) — THE PASSWORD IS NO LONGER RETURNED, and this is the deliberate half of the fix.
  //
  // `generateTempPassword()` produced a value that was embedded in the draft and returned to the caller,
  // and NOTHING EVER APPLIED IT to the res.users record. The credential did not work. That is worse than
  // returning none: it sends whoever received it to debug an authentication problem that does not exist,
  // against a login that has no password at all.
  //
  // The brief offered both repairs — apply it, or stop returning it. Applying it was rejected: it would
  // turn a route that creates an unusable login into one that mints a WORKING credential, which is a real
  // expansion of what this endpoint can do, decided as a side effect of a security round. Removing the
  // false credential closes the defect without enlarging the route. If a working password is wanted, that
  // is a product decision to take deliberately.
  res.json({
    source: "Odoo",
    portalStatus,
    portalUser,
    passwordNote: "No password is set on this login and none is returned. Set one in Odoo before sending.",
    emailDraft,
    sendDisabledNote: "Sending is disabled. Copy the message below and send it manually."
  });
});

const nexoraUnbuiltHandler = routeAuthorityRegistry.fixedUnbuiltHandler("POST /nexora-ai/chat", {
  contract: "nexora-ai-release-v1",
});
app.post("/nexora-ai/chat", nexoraUnbuiltHandler);

app.get("/health", (_req, res) => {
  // R-13 (UID 1434): the suppression marker went to the stream it had just suppressed, so a block was
  // visible only to whoever happened to be reading the log at that moment. This is the pollable half of
  // the fix; the durable half is an audit-ledger entry. The COUNT only — never the blocked text, which
  // is the thing being suppressed.
  // R12_DISABLE=surface removes BOTH sinks, not just the ledger one. An earlier version disabled only
  // the ledger write, so the fail-when-disabled run still passed the /health rows and the token looked
  // like it owned less than it does — a disable that does not disable everything it names is a weaker
  // claim wearing a stronger label.
  if (LEAK_DISABLED === "surface") { res.json({ ok: true }); return; }
  res.json({ ok: true, credentialWriteBlocks: secretWriteBlocks });
});

// ── Bootstrap admin account (idempotent) — ensures at least one login exists ──
// Driven by env: ADMIN_EMAIL, ADMIN_PASSWORD (required to create a new one), ADMIN_NAME.
function seedAdminAccount() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email) return;
  let a = accounts.find((x) => x.email === email);
  if (a) {
    let changed = false;
    // T1.5: promoting an existing account to admin moves it OUT of the client role, so the portal grant
    // goes with it — the same invariant both member-management writers enforce. Low stakes (the value is
    // inert for a non-client, and this path already hands the account full admin), but an invariant with
    // an exception is not an invariant, and a stale grant would resurrect on a later demotion to client.
    // THIS RESTART IS THE RECOVERY PATH, so it must restore an Administrator and not the word. It used to
    // set roleKey and status and stop there, which left the ROLE TEMPLATE wherever a demotion had put it —
    // and the template is what resolveCapabilities and securityRankForAccount read. The result answered to
    // "Administrator" with rank 1 and 37 of 38 capabilities, and reset-password returned 403: complete
    // enough to look recovered, and missing the capability you reach for at the moment you need it.
    // A per-account deny override survives the same way, so the break-glass path clears the denials it
    // would otherwise be blocked by. Every field restored is named in the log line: a recovery that does
    // not say what it did is a recovery somebody has to re-derive under pressure.
    const restored = [];
    if (a.roleKey !== "admin") { a.roleKey = "admin"; a.role = "Administrator"; a.portalCategories = null; restored.push("roleKey"); }
    if (a.roleTemplateKey !== "administrator") { a.roleTemplateKey = "administrator"; restored.push("roleTemplateKey"); }
    if (a.status !== "active") { a.status = "active"; restored.push("status"); }
    if (Array.isArray(a.capabilityOverrides?.deny) && a.capabilityOverrides.deny.length) {
      a.capabilityOverrides = { allow: [...(a.capabilityOverrides.allow || [])], deny: [] };
      restored.push("capabilityOverrides.deny");
    }
    // 1811: the break-glass password meets the same rule as every other password. One that does not is refused and
    // said so (never printed); the account keeps its current password and everything else above is still restored.
    if (password && String(process.env.ADMIN_PASSWORD_RESET).toLowerCase() === "true") {
      if (setAccountPassword(a, password, password)) console.error(`Bootstrap admin: ADMIN_PASSWORD was NOT applied. ${passwordRuleError(password, password)}`);
      else restored.push("passwordHash");
    }
    changed = restored.length > 0;
    if (changed) {
      saveAccounts();
      console.log(`Ensured bootstrap admin account: ${email} — restored ${restored.join(", ")}.`);
      // What it does NOT restore, stated because silence here reads as completeness: the account's own
      // capabilities array, its company binding, its allowedPages, and anything another account holds.
      console.log("Bootstrap admin: allowedPages, companyId and per-account capability grants are left as they are.");
    }
    return;
  }
  if (!password) { console.warn("ADMIN_EMAIL is set but ADMIN_PASSWORD is missing — no admin was seeded."); return; }
  // Checked before an id is allocated, so a refused seed spends nothing.
  if (passwordRuleError(password, password)) { console.error(`Admin seed refused: ADMIN_PASSWORD does not meet the password rule. ${passwordRuleError(password, password)}`); return; }
  const seededId = allocateAccountId();
  if (seededId === null) { console.error("Admin seed refused: the account sequence could not be persisted."); return; }
  // roleTemplateKey, not just roleKey: the template is what resolveCapabilities reads, so an account
  // seeded without it resolves to the legacy default and is an Administrator in name only. See the
  // ensure-path above, which had exactly that defect.
  const seededAt = new Date().toISOString();
  a = { id: seededId, name: process.env.ADMIN_NAME || "Administrator", nameChangedAt: seededAt, email, role: "Administrator", roleKey: "admin", roleTemplateKey: "administrator", allowedPages: null, status: "active", passwordHash: null, createdAt: seededAt, invitedBy: "system" };
  setAccountPassword(a, password, password);
  accounts.push(a); saveAccounts();
  console.log(`Seeded bootstrap admin account: ${email}`);
}
try { seedAdminAccount(); } catch (err) { console.error("Admin seed failed:", err.message); }

// ── ROLE SPLIT: one stored row per position, per company (server/role-split.mjs) ─────────────────────
// PLANNED on every boot from the live stores; APPLIED only on a boot whose ROLE_SPLIT_APPLY equals the plan's
// hash, i.e. the hash of the rehearsal the operator approved, recomputed here from the live data. A changed
// store gives a different hash and the boot refuses, changing nothing. It runs after the admin seed so the
// Administrator's row is final, and before listen so no request sees a half-applied store.
function configuredCompanyIdFromEnv(name) {
  const raw = process.env[name];
  return typeof raw === "string" && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}
const roleSplitCompanyIds = () => ({ kozman: configuredCompanyIdFromEnv("UID1723_KOZMAN_COMPANY_ID"), benchmark: configuredCompanyIdFromEnv("UID1723_BENCHMARK_COMPANY_ID") });
const sha256OfFile = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
// The position row an account's OWN title names in ITS OWN company, when that row exists and its template is
// the account's template. Otherwise none, and the account resolves exactly as it did before the split. Every
// writer of title, company or template calls this, so a new or edited account can never land on a shared row
// by accident and never on another company's position.
function positionKeyForAccount(account) {
  const companyKey = companyKeyForAccount(account, roleSplitCompanyIds());
  const pos = companyKey ? positionForTitle(companyKey, account?.position) : null;
  if (!pos || pos.templateKey !== accountRoleTemplateKey(account)) return null;
  return roles.some((row) => row?.key === pos.key && row.positionOf && typeof row.positionOf === "object") ? pos.key : null;
}
// The roster sheet the plan checks every account against (server/role-split.mjs rule 6): the .xlsx workbook, read
// with the server's own roster reader and the same company-id settings, or a .json { people: [ { name, email,
// company: "kozman"|"benchmark", position } ] } turned into the same rows by the same reader. Returns the rows, or a
// string saying why they could not be read, or null when ROLE_SPLIT_ROSTER is not set.
function loadRoleSplitRoster() {
  const file = String(process.env.ROLE_SPLIT_ROSTER || "").trim();
  if (!file) return null;
  try {
    let sheets;
    if (/\.json$/i.test(file)) {
      const doc = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!Array.isArray(doc?.people)) throw new Error("a .json roster must hold { people: [ { name, email, company, position } ] }");
      sheets = [["kozman", "Kozman & Co User Accounts"], ["benchmark", "Benchmark User Accounts"]].map(([company, name]) => ({ name,
        rows: doc.people.filter((p) => String(p?.company || "").toLowerCase() === company)
          .map((p, i) => [String(i + 1), String(p.name || p.email || ""), String(p.email || ""), String(p.position || ""), "Active", ""]) }));
    } else sheets = parseRosterWorkbookBytes(fs.readFileSync(file));
    const { desired } = desiredRosterAccounts(sheets, roleSplitCompanyIds());
    return desired.map((r) => ({ email: r.email, companyId: r.companyId, companyKey: r.companyKey, position: r.position }));
  } catch (err) { return `the roster sheet could not be read (${constructedText(err.message, 200)})`; }
}
(function roleSplitAtBoot() {
  const positionRows = roles.filter((r) => r?.positionOf && typeof r.positionOf === "object");
  if (appliedRoleMigrations.includes(ROLE_SPLIT_MIGRATION_ID)) {
    const dangling = accounts.filter((a) => a.positionKey && !positionRows.some((r) => r.key === a.positionKey));
    console.log(`[role-split] applied: ${positionRows.length} position row(s); ${accounts.filter((a) => a.positionKey).length} account(s) on their own position row; `
      + `${dangling.length} naming a row that does not exist${dangling.length ? ` (${dangling.map((a) => `#${a.id}`).join(", ")} resolve to their overrides only)` : ""}.`);
    return;
  }
  const plan = planRoleSplit({ accounts, roles, companyIds: roleSplitCompanyIds(), appliedMigrations: appliedRoleMigrations, roster: loadRoleSplitRoster() });
  const want = String(process.env.ROLE_SPLIT_APPLY || "").trim();
  const summary = `plan ${plan.planHash}: ${plan.rows?.length ?? 0} position row(s), ${plan.assignments?.length ?? 0} account(s) positioned, `
    + `${plan.unpositioned?.length ?? 0} kept on their current row, disable ${plan.disable ? `#${plan.disable.id}` : "nobody"}, `
    + `roster sheet ${plan.rosterPeople === null || plan.rosterPeople === undefined ? "not given" : `${plan.rosterPeople} people`}`;
  if (!want) {
    console.log(`[role-split] NOT APPLIED: ${summary}${plan.refusals.length ? `; it would be REFUSED: ${plan.refusals.join(" | ")}` : ""}. `
      + "To apply the approved rehearsal, set ROLE_SPLIT_APPLY to its plan hash for ONE boot.");
    return;
  }
  if (plan.refusals.length) { console.error(`[role-split] REFUSED, nothing changed: ${plan.refusals.join(" | ")}`); return; }
  if (want !== plan.planHash) {
    console.error(`[role-split] REFUSED, nothing changed: ROLE_SPLIT_APPLY names ${want}, but the live stores give ${plan.planHash}. `
      + "The data has changed since the rehearsal; rehearse again.");
    return;
  }
  // Backups first, each verified by reading it back and comparing its hash with the store's.
  const taken = [];
  for (const file of [ACCOUNTS_PATH, ROLES_PATH]) {
    const b = backupStoreFile(file, ROLE_SPLIT_MIGRATION_ID);
    let verified = false;
    try { verified = Boolean(b.ok && b.path && sha256OfFile(b.path) === sha256OfFile(file)); } catch { verified = false; }
    if (!verified) { console.error(`[role-split] ABORTED, nothing changed: the backup of ${file} could not be verified (${b.reason || "its hash differs from the store"}).`); return; }
    taken.push(b.path);
  }
  const priorAccounts = JSON.parse(JSON.stringify(accounts));
  const priorRoles = JSON.parse(JSON.stringify(roles));
  // Each store is restored on its own and then CHECKED by hash against its backup, so the line says exactly
  // what is on disk: a file the failed write never touched reads "unchanged", not "restore failed".
  const rollBack = (why) => {
    accounts = priorAccounts; roles = priorRoles;
    const outcome = [[taken[0], ACCOUNTS_PATH], [taken[1], ROLES_PATH]].map(([backup, file]) => {
      const same = () => { try { return sha256OfFile(file) === sha256OfFile(backup); } catch { return false; } };
      if (same()) return { file, state: "unchanged" };
      try { fs.copyFileSync(backup, file); } catch { /* checked below */ }
      return { file, state: same() ? "restored" : "NOT RESTORED" };
    });
    const summary = outcome.map((o) => `${path.basename(o.file)} ${o.state}`).join(", ");
    why = constructedText(why, 600);
    if (outcome.some((o) => o.state === "NOT RESTORED")) {
      console.error(`[role-split] FAILED (${why}); *** RESTORE INCOMPLETE: ${summary}. Copy these verified backups back by hand before the next boot: ${taken.join(", ")} ***`);
    } else console.error(`[role-split] FAILED and ROLLED BACK (${why}): ${summary}; nothing is applied.`);
  };
  applyRoleSplitInMemory(plan, { accounts, roles });
  const rolesWritten = saveRoles() !== false;
  let accountsWritten = false;
  if (rolesWritten) { try { neutraliseAccountText(accounts); accountsWritten = writeStoreFile(ACCOUNTS_PATH, accounts, { atomic: true }) !== false; } catch { accountsWritten = false; } }
  if (!rolesWritten || !accountsWritten) { rollBack(`the ${rolesWritten ? "account" : "role"} store could not be written`); return; }
  let problems;
  try {
    problems = verifyRoleSplit(plan, { accounts: JSON.parse(fs.readFileSync(ACCOUNTS_PATH, "utf8")), roles: JSON.parse(fs.readFileSync(ROLES_PATH, "utf8")) });
  } catch (err) { problems = [`the re-read failed: ${err.message}`]; }
  if (problems.length) { rollBack(`the re-read differs from the plan: ${problems.slice(0, 5).join("; ")}${problems.length > 5 ? ` and ${problems.length - 5} more` : ""}`); return; }
  // The ledger is what stops a second apply. If it cannot be written the split is undone, rather than left on
  // disk unrecorded (the next boot would then refuse, naming its own rows).
  let ledgered = false;
  try {
    writeStoreFile(ROLE_MIGRATIONS_PATH, [...appliedRoleMigrations, ROLE_SPLIT_MIGRATION_ID], { trailingNewline: true });
    ledgered = JSON.parse(fs.readFileSync(ROLE_MIGRATIONS_PATH, "utf8")).includes(ROLE_SPLIT_MIGRATION_ID);
  } catch { ledgered = false; }
  if (!ledgered) { rollBack("the migration ledger could not be written"); return; }
  appliedRoleMigrations.push(ROLE_SPLIT_MIGRATION_ID);
  appendAudit(null, "roles", `split the stored roles into one row per position (${plan.rows.length} rows, ${plan.assignments.length} accounts), plan ${plan.planHash.slice(0, 16)}`,
    { planHash: plan.planHash, rows: plan.rows.map((r) => r.key), assignments: plan.assignments.map((x) => ({ id: x.id, positionKey: x.positionKey })) });
  if (plan.disable) {
    appendAudit(null, "security", `disabled account #${plan.disable.id} ${plan.disable.name}, the dormant company-less legacy account (reversible: nothing was deleted)`,
      { accountId: plan.disable.id, statusBefore: plan.disable.statusBefore, statusAfter: "disabled" });
  }
  console.log(`[role-split] APPLIED: ${summary}. Backups: ${taken.join(", ")}. Re-read from disk: every account resolves as planned.`);
})();

// ── Production: serve the built SPA and fall back to index.html for client routes ──
if (isProd) {
  const distDir = path.join(__dirname, "..", "dist");
  app.use(express.static(distDir));
  const API_PREFIXES = /^\/(api\/|auth\/|dashboard|integrations|insights|nexora-ai|emails|health)/;
  app.use((req, res, next) => {
    if (req.method !== "GET" || API_PREFIXES.test(req.path)) return next();
    res.sendFile(path.join(distDir, "index.html"));
  });
}

// ══ R-12 — THE FORTIETH ROUTE, on purpose ════════════════════════════════════════════════════════
//
// The finding is that ~39 call sites hold the property by discipline and nothing would catch the next
// one. A backstop that has only ever run behind conforming code is indistinguishable from no backstop,
// so these routes do exactly what the convention forbids — throw the raw axios error, and log the error
// OBJECT — and the harness asserts the backstop catches them.
//
// MOUNTED UNDER /health, not /integrations. Under /integrations they returned 401 before the handler
// ran, so every assertion about them passed while nothing had executed — a vacuous green over a route
// that never fired. /health is inside API_PREFIXES (so the SPA fallback does not swallow it) and
// outside PROTECTED_PREFIXES (so no session is needed to provoke the throw).
//
// REGISTERED ONLY WHEN `R12_LEAK_PROBE=1`. It is never set in a deployment, and the deploy's config
// pre-flight reads every key this release makes load-bearing, so an accidental set is visible there.
// Keeping them in this file rather than in a patched scratch tree is deliberate: a backstop tested
// against a modified copy of the server is a backstop tested against something that is not the server.
if (process.env.R12_LEAK_PROBE === "1") {
  // (a) throws the raw axios error — the object that carries `err.config.data`
  app.get("/health/__r12_throw_raw", async (_req, _res) => {
    await axios.post(`${odooBaseUrl()}/jsonrpc`, {
      jsonrpc: "2.0", method: "call",
      params: { service: "common", method: "authenticate", args: [odooDatabase(), process.env.ODOO_USERNAME, odooPassword(), {}] }, id: 1,
    }, { timeout: 1 });   // 1ms: guarantees a rejection carrying the request body
  });
  // (b) logs the error OBJECT, the shape :4225 used before this round
  app.get("/health/__r12_log_object", async (_req, res) => {
    try {
      await axios.post(`${odooBaseUrl()}/jsonrpc`, {
        jsonrpc: "2.0", method: "call",
        params: { service: "common", method: "authenticate", args: [odooDatabase(), process.env.ODOO_USERNAME, odooPassword(), {}] }, id: 1,
      }, { timeout: 1 });
    } catch (err) { console.error("R12 raw object:", err); }
    res.json({ ok: true });
  });
  // (c) an unhandled rejection carrying the credential, with no catch anywhere
  app.get("/health/__r12_unhandled", (_req, res) => {
    Promise.reject(new Error("carrying " + odooPassword()));
    res.json({ ok: true });
  });
  // (d) writes a chosen encoding of the secret STRAIGHT to stdout, bypassing constructedText — so the
  //     write hook is the only remaining control and the four-encoding assertion tests IT, not the
  //     layer above it. Without this the encoding rows pass because nothing ever reaches the hook,
  //     which proves the earlier layer works and says nothing about the last line of defence.
  app.get("/health/__r12_write", (req, res) => {
    const secret = odooPassword();
    const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
    const jsn = (s) => JSON.stringify(s).slice(1, -1);
    const forms = {
      raw: secret,
      json: jsn(secret),
      uri: encodeURIComponent(secret),
      b64: b64(secret),
      // R-13: the five the audit got past the enumerated list, plus one chosen here rather than by the
      // audit — the point of the last one is that it was on nobody's list when the matcher was written,
      // so it tests the decoder rather than the enumeration.
      b64url: Buffer.from(secret, "utf8").toString("base64url"),
      hex: Buffer.from(secret, "utf8").toString("hex"),
      json2: jsn(jsn(secret)),                                     // double-JSON
      b64json: b64(jsn(secret)),                                   // base64 of the JSON-escaped form
      b64url_of_uri: Buffer.from(encodeURIComponent(secret), "utf8").toString("base64url"), // mine
    };
    const chosen = forms[String(req.query.form || "raw")] || forms.raw;
    process.stdout.write(`R12 direct write: ${chosen}\n`);
    res.json({ ok: true, form: String(req.query.form || "raw"), known: Object.keys(forms) });
  });
  // R-13 — THE SPLIT WRITE. Two `process.stdout.write` calls, each carrying half the secret. A hook
  // that inspects chunks in isolation matches neither half and the whole value lands on stdout. This is
  // the structural case, and it is deliberately reachable with no encoding involved at all.
  app.get("/health/__r13_split", (req, res) => {
    const secret = odooPassword();
    const at = Math.max(1, Math.min(secret.length - 1, Number(req.query.at) || Math.floor(secret.length / 2)));
    process.stdout.write(`R13 split write part 1: ${secret.slice(0, at)}`);
    process.stdout.write(`${secret.slice(at)} :end\n`);
    res.json({ ok: true, at });
  });
  // The same split in thirds, so the hold-back is not shown working against a single chosen boundary.
  app.get("/health/__r13_split3", (_req, res) => {
    const secret = odooPassword();
    const a = Math.floor(secret.length / 3);
    const b = Math.floor((secret.length * 2) / 3);
    process.stdout.write(`R13 thirds: ${secret.slice(0, a)}`);
    process.stdout.write(secret.slice(a, b));
    process.stdout.write(`${secret.slice(b)} :end\n`);
    res.json({ ok: true });
  });
  console.warn("[R12] leak-probe routes registered — R12_LEAK_PROBE=1. Never set this in a deployment.");
}

// ══ R-12 R-2 — THE LAST-RESORT ERROR HANDLER (UID 1300) ══════════════════════════════════════════
//
// A malformed request body returned 400 WITH A FULL STACK TRACE to any unauthenticated caller. It
// reported position rather than content, so the body itself was not echoed — the lower severity — but
// it disclosed the absolute deployment path, the directory structure, library versions and line
// numbers. That is also the mechanism that let credential safety rest on convention: a route that
// throws before reaching its own `try` had nowhere to land but Express's default handler, which prints
// the stack.
//
// FOUR ARITY IS WHAT MAKES IT AN ERROR HANDLER. Express dispatches to a middleware with four declared
// parameters only when something was thrown or passed to next(err); `next` is unused and must still be
// declared, or this silently becomes ordinary middleware that never runs.
//
// REGISTERED LAST, after every route and after the SPA fallback, because Express matches in order. 1865: it said so
// and was not: it was registered here, at the listen call, with the engagement, milestone, closing, automation and
// every CRM route registered below it, so an error thrown in any of those reached Express's default handler (a stack
// trace in development) instead of this one. It is now DEFINED here and REGISTERED at the end of the file.
//
// DIAGNOSTICS ARE NOT LOST — only the RESPONSE changes. The stack still reaches the server log,
// scrubbed and character-bounded. An error handler that makes debugging harder is one that gets
// removed, and then the disclosure comes back with it.
// 1879 — THE PATH THIS HANDLER LOGS CARRIES NO TOKEN. /invites/<token> and /password-reset/<token> put a live credential
// in the URL, and a malformed body fails in the JSON parser before any route, so this line wrote the token to the log.
// The segment after those two prefixes is replaced, and so is any other segment long enough to be a token.
const TOKEN_PATH = /^(\/integrations\/odoo\/(?:invites|password-reset))\/[^/]+/;
function loggedRequestPath(p) {
  return String(p || "").replace(TOKEN_PATH, "$1/:token").split("/").map((seg) => (/^[A-Za-z0-9_%-]{24,}$/.test(seg) ? ":redacted" : seg)).join("/");
}
// eslint-disable-next-line no-unused-vars
function lastResortErrorHandler(err, req, res, next) {
  const status = Number(err && (err.status || err.statusCode)) || 500;
  // The log keeps the detail. `err.stack` is a string built by V8 from frames — it does not walk
  // `err.config`, so it cannot carry the axios request body; it is scrubbed anyway, because a stack
  // message can be constructed from a value the caller supplied.
  console.error(`[unhandled ${req.method} ${constructedText(loggedRequestPath(req.path), 120)}] `
    + constructedText(err && err.stack ? err.stack : safeErrorMessage(err), 2000));
  if (res.headersSent) return;
  // The RESPONSE is constructed, never derived. A malformed body is the caller's own mistake and they
  // are told that much — enough to fix their request, and nothing about this deployment.
  const clientFacing = status >= 400 && status < 500
    ? "The request could not be read. Check that the body is valid JSON and matches the documented shape."
    : "Something went wrong handling that request.";
  res.status(status).json({ error: clientFacing, code: status >= 400 && status < 500 ? "BAD_REQUEST" : "INTERNAL_ERROR" });
}

// Ticket 1788: the success path hangs off the server's own 'listening' event, NOT the app.listen callback.
// Express 5 also registers that callback as a one-shot 'error' listener (express/lib/application.js,
// `server.once('error', done)`), so a callback that ignored its argument announced success, set
// serverListening and printed the verdict line when the port was taken — and the process ran on.
const apiServer = app.listen(port);
apiServer.once("listening", () => {
  // R-13: the line that divides "a startup failure, exit and let the supervisor act" from "one
  // request's failure, stay up for everyone else". Set BEFORE the log line, so a handler firing during
  // this callback already sees the server as serving.
  serverListening = true;
  flushSecretWriteBlocks();          // drain anything the hook blocked before the ledger was reachable
  console.log(`Audit consultancy API running on http://localhost:${port}`);
  logScheduledOdooTargetVerdict();   // unconditional: prints on permit AND on refusal
  startSchedulers();                 // ticket 1788: armed by a real listen only, never at module scope
});

apiServer.on("error", (error) => {
  if (serverListening) {
    // R-13: after listen, a failure belongs to one request or one accept; the process stays up.
    console.error("Audit consultancy API server error:", error.message);
    return;
  }
  // Before listen nothing is served and nothing depends on the process. No scheduler timer exists yet
  // (startSchedulers runs only from 'listening'), and exiting ends every other timer, so a failed start
  // cannot keep running the Odoo jobs. Exit 1 so the supervisor (Restart=on-failure) sees the failure.
  console.error("Audit consultancy API failed to start:", error.message);
  console.error("[startup] the API could not bind its port — exiting 1 so the supervisor sees a failed start.");
  process.exit(1);
});

// ── Daily 9 AM overdue scan (Workstream G) ──────────────────────────────────
// In-process scheduler (no system cron). Scans Odoo for active tasks past their
// deadline and pushes "⚠️ Overdue" notifications for managers/operations/owners.
async function runOverdueScan() {
  try {
    if (!scheduledJobTarget("overdue scan").allowed) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    // Ticket 1850: `state` is requested and done-ness is the dashboard's (odooTaskIsDone), not the stage name alone.
    const tasks = await searchReadOdoo("project.task", [["date_deadline", "<", todayIso]], ["id", "name", "stage_id", "state", "date_deadline", "project_id"], { limit: 500 });
    const overdue = tasks.filter((t) => !odooTaskIsDone(t));
    if (overdue.length) {
      pushNotification({
        type: "overdue_digest",
        message: `⚠️ ${overdue.length} task${overdue.length === 1 ? "" : "s"} overdue across active projects.`,
        audience: "managers"
      });
    }
    console.log(`[overdue-scan] ${overdue.length} overdue task(s) at ${new Date().toISOString()}`);
  } catch (error) {
    console.error("Overdue scan failed:", error.message);
  }
  // Run the enabled automation recipes + due recurring engagements on the same daily tick (hoisted; defined below).
  try { await runAutomations(); } catch (e) { /* logged inside */ }
  try { await runAutomaticMonthlyEngagements("recurring scheduler"); } catch (e) { /* logged inside */ }
  try { await scanClosings(); } catch (e) { /* logged inside */ }
}

function scheduleDailyOverdueScan(hour = 9) {
  const now = new Date();
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  const msUntil = next - now;
  setTimeout(() => {
    runOverdueScan();
    setInterval(runOverdueScan, 24 * 60 * 60 * 1000);
  }, msUntil);
  console.log(`[scheduler] Daily overdue scan scheduled for ${next.toISOString()}`);
}
// Ticket 1788: both timers used to be armed right here at module scope, before the listen outcome was
// known, so a process whose port was taken kept running the Odoo jobs. Called from the 'listening'
// handler above, and only there.
function startSchedulers() {
  scheduleDailyOverdueScan(9);
  // Startup catch-up is opt-in. Deployments restart with automatic processing disabled so an approved
  // backfill can be previewed and reviewed before any Odoo write; the manual materialize route remains
  // available because it does not enter through this automatic trigger.
  setTimeout(() => { runAutomaticMonthlyEngagements("startup trigger").catch((e) => console.error("Startup monthly engagements run failed:", e.message)); }, 5000);
}

// ── Scan / automation trigger authority ──────────────────────────────────────────────────────────
// These routes write no Odoo record themselves — they INVOKE the background jobs that do. That
// indirection is exactly why they were missed: a route-level review greps for executeOdoo, finds
// nothing, and moves on. runOverdueScan alone reaches runAutomations + runMonthlyEngagements +
// scanClosings, which between them create project.project, project.milestone and project.task rows.
// (Round 7 removed the fourth job, which rewrote crm.lead stages.)
//
// The sharpest symptom: POST /closings/scan was ALREADY gated on createEngagement, while
// runOverdueScan called scanClosings() internally with no gate at all. The gated route's own effect
// was reachable through its ungated sibling. A gate a wrapper can walk around is not a gate — so every
// entry point into this machinery demands the same AUTHORITY.
//
// R-22b — "the same authority", NOT "the same capability", and the distinction is now load-bearing.
// There are FOUR entry points, not three: the three below share rejectScanTrigger and now demand
// `runFirmWideJobs`, while POST /closings/scan (:9610) reaches scanClosings() through the delivery
// -milestone family (close / reopen / closings-scan, gated together) and still demands
// `createEngagement`. It is deliberately left there: it is a member of BOTH families, and pulling it
// out of the milestone family to join this one would re-open the "gating one of N" hole at the other
// end.
//
// R-25 / UID 1548 — "SAME HOLDER SET BY CONSTRUCTION" WAS FALSE, AND THIS IS THE CORRECTION.
// What that phrase described was DEFAULT_ROLES, which governs only a store that does not exist yet.
// Every deployed roles.json already exists, so the claim was about a population the running system is
// not in — the seed-versus-store confusion again, this time in the CHECK rather than in the change.
// The holder sets can and do diverge at runtime: `PUT /roles/:key` edits any unlocked position, and
// `POST /roles` mints custom ones, so a position can hold `runFirmWideJobs` without `createEngagement`
// and reach scanClosings() through runOverdueScan while this route's sibling refuses it.
//
// What actually keeps it closed is now a runtime check, not a construction: roleStoreIntegrityFindings()
// re-reads roles.json FROM DISK on every boot and names any position — custom included — holding one
// capability without the other. docs/r22-capability-vocabulary-matrix.mjs asserts the same equality
// against the LIVE store rather than against the seed.
const SCAN_TRIGGER_ERROR = "You do not have permission to run scheduled scans and automations.";
function rejectScanTrigger(req, res) {
  // R-22b - `runFirmWideJobs`, a capability named for what these routes DO. It replaces two earlier
  // answers, and the reason each was wrong is the whole point of the name:
  //
  //   createEngagement (base) was a CRM/delivery capability guarding a firm-wide job trigger — the
  //   right holders for the wrong reason, so the next person to re-scope CRM would have moved them.
  //
  //   manageIntegrations (R-22) meant "may configure external services" and carries the
  //   credential-bearing PUT /email-config. None of these three routes is that, and routing them
  //   through it NARROWED the holder set from five roles to two as a side effect of a naming fix.
  //
  // THIS RESTORES THE BASE HOLDER SET: admin, ceo, coo, hr_head, manager — the same five that held
  // createEngagement at base. A pre-existing roles.json is filled by the
  // 2026-08-add-runfirmwidejobs-capability migration below, because DEFAULT_ROLES only seeds a store
  // that does not exist yet; without that fill every deployed store would silently keep only the two
  // roles accountCan short-circuits (admin, ceo).
  //
  // THREE ROUTES REACH THIS HELPER, not one — count them before moving this guard again:
  // POST /notifications/scan-overdue, POST /automations/run, PUT /automations/:id.
  if (accountCan(req.account, "runFirmWideJobs")) return false;
  res.status(403).json({ error: SCAN_TRIGGER_ERROR });
  return true;
}

// Manual trigger for testing the overdue scan without waiting for 9 AM.
app.post("/integrations/odoo/notifications/scan-overdue", async (req, res) => {
  if (rejectScanTrigger(req, res)) return;
  await runOverdueScan();
  res.json({ source: "server", ok: true, unread: notifications.filter((n) => !n.read).length });
});

// ── Automation recipes — non-destructive alert/reminder rules toggled in Settings → Automations.
// Evaluated on the daily scheduler and on-demand; each only pushes notifications, deduped per task.
const AUTOMATIONS_PATH = path.join(DATA_DIR, "automations.json");
const DEFAULT_AUTOMATIONS = [
  { id: "overdue_alert", type: "overdue_alert", label: "Overdue task alert", description: "When an active task passes its deadline, notify managers.", enabled: false, config: {}, seen: [], lastRun: null, lastCount: 0 },
  { id: "deadline_reminder", type: "deadline_reminder", label: "Deadline reminder", description: "A few days before a task is due, send a heads-up so it isn't missed.", enabled: false, config: { daysBefore: 3 }, seen: [], lastRun: null, lastCount: 0 },
  { id: "unassigned_alert", type: "unassigned_alert", label: "Unassigned task alert", description: "Flag active tasks that still have no assignee.", enabled: false, config: {}, seen: [], lastRun: null, lastCount: 0 },
  { id: "review_reminder", type: "review_reminder", label: "Stuck-in-review reminder", description: "Notify when tasks are sitting in a review stage awaiting sign-off.", enabled: false, config: { stageKeyword: "Review" }, seen: [], lastRun: null, lastCount: 0 },
];
let automations = [];
try { if (fs.existsSync(AUTOMATIONS_PATH)) automations = JSON.parse(fs.readFileSync(AUTOMATIONS_PATH, "utf8")) || []; } catch (err) { console.error("Failed to load automations:", err.message); }
// Merge defaults so new recipes appear, while keeping saved enabled/config/seen.
{
  const byId = Object.fromEntries((automations || []).map((a) => [a.id, a]));
  automations = DEFAULT_AUTOMATIONS.map((d) => ({ ...d, ...(byId[d.id] || {}), type: d.type, label: d.label, description: d.description }));
}
function saveAutomations() { try { writeStoreFile(AUTOMATIONS_PATH, automations); } catch (err) { console.error("Failed to save automations:", err.message); } }
saveAutomations();
function publicAutomations() { return automations.map(({ seen, ...rest }) => ({ ...rest, seenCount: (seen || []).length })); }

async function runAutomations() {
  try {
    if (!scheduledJobTarget("automation recipes").allowed) return;
    const active = automations.filter((a) => a.enabled);
    if (!active.length) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    // Ticket 1850: same predicate as the overdue scan and the dashboard, so `state` is requested here too.
    const tasks = await searchReadOdoo("project.task", [], ["id", "name", "stage_id", "state", "date_deadline", "user_ids", "project_id"], { limit: 1000 });
    const isActive = (t) => !odooTaskIsDone(t);
    const activeTasks = tasks.filter(isActive);
    let changed = false;
    for (const rule of active) {
      const seen = new Set(rule.seen || []);
      let matches = [];
      let verb = "flagged";
      if (rule.type === "overdue_alert") {
        matches = activeTasks.filter((t) => t.date_deadline && String(t.date_deadline).slice(0, 10) < todayIso);
        verb = "overdue";
      } else if (rule.type === "deadline_reminder") {
        const days = Math.max(1, Math.min(30, Number(rule.config && rule.config.daysBefore) || 3));
        const horizon = new Date(); horizon.setDate(horizon.getDate() + days);
        const horizonIso = horizon.toISOString().slice(0, 10);
        matches = activeTasks.filter((t) => { const d = t.date_deadline && String(t.date_deadline).slice(0, 10); return d && d >= todayIso && d <= horizonIso; });
        verb = "due soon";
      } else if (rule.type === "unassigned_alert") {
        matches = activeTasks.filter((t) => !((t.user_ids || []).length));
        verb = "unassigned";
      } else if (rule.type === "review_reminder") {
        const kw = String((rule.config && rule.config.stageKeyword) || "Review").toLowerCase();
        matches = activeTasks.filter((t) => odooName(t.stage_id).toLowerCase().includes(kw));
        verb = "awaiting review";
      }
      const fresh = matches.filter((t) => !seen.has(t.id));
      if (fresh.length) {
        // 1878: only a SAVED notice marks its tasks seen; a failed save returns null and the next run retries.
        if (pushNotification({ type: "automation", message: `🤖 ${rule.label}: ${fresh.length} task${fresh.length === 1 ? "" : "s"} ${verb}.`, audience: "managers" })) {
          fresh.forEach((t) => seen.add(t.id));
        }
      }
      // Keep `seen` bounded to current matches so a task that's resolved then recurs can re-fire.
      const matchIds = new Set(matches.map((t) => t.id));
      rule.seen = [...seen].filter((id) => matchIds.has(id)).slice(-1000);
      rule.lastRun = new Date().toISOString();
      rule.lastCount = fresh.length;
      changed = true;
    }
    if (changed) saveAutomations();
  } catch (error) {
    console.error("Automation run failed:", error.message);
  }
}

// SCOPE. This route is Settings-owned and Administrator-only, so there is one audience and one shape.
// It used to say the opposite, and kept the code to match: the rules were firm-wide configuration every
// staff role fetched on mount, while lastCount / seenCount — counts computed over every task in the firm,
// and a count is its own leak — were stripped for anyone who was not firm-wide. Once the Settings gate
// admits the exact Administrator only, and the Administrator is firm-wide by definition, the stripping
// branch could not run: dead code under a comment asserting the reverse of what the route now does.
// If Settings is ever reopened to a scoped role, the telemetry decision above is the one to restore,
// deliberately, with a row that fails without it.
app.get("/integrations/odoo/automations", async (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  res.json({ source: "server", automations: publicAutomations() });
});
app.put("/integrations/odoo/automations/:id", (req, res) => {
  // Standing config, not a one-off: whatever is enabled here is re-evaluated by runAutomations on every
  // daily tick. Gating the trigger but not the rules it executes would leave the same class open.
  //
  // WHY A CONFIG ROUTE SITS IN A *JOBS* CAPABILITY — the honest limit of the name. This route edits a
  // rule; it does not run one. On the label alone it belongs with configuration. It is here because the
  // scheduler executes whatever is enabled, so a standing rule you can enable is a job you can cause:
  // the two cannot be separated by an authority boundary, only by a delay. Splitting them would gate
  // the trigger and leave the same firm-wide writes reachable by editing the rule that fires it.
  //
  // So the imprecision is DELIBERATE AND REASONED rather than inherited — and no numeric split trigger
  // is attached to it. The last one ("if a second firm-wide-job route appears, split") was already
  // satisfied by the population that existed when it was written, which is what a count-based trigger
  // does: it reads as a condition someone will check and is in fact a decision already made. If these
  // routes should ever separate, the argument above is what has to stop being true.
  if (settingsAdministratorOnly(req, res)) return;
  if (rejectScanTrigger(req, res)) return;
  const rule = automations.find((a) => a.id === req.params.id);
  if (!rule) { res.status(404).json({ error: "Automation not found." }); return; }
  if (typeof req.body?.enabled === "boolean") rule.enabled = req.body.enabled;
  if (req.body?.config && typeof req.body.config === "object") rule.config = { ...rule.config, ...req.body.config };
  if (!rule.enabled) rule.seen = []; // reset dedupe when off, so re-enabling re-evaluates from scratch
  saveAutomations();
  if (typeof req.body?.enabled === "boolean") appendAudit(req, "automation", `${rule.enabled ? "enabled" : "disabled"} automation "${rule.label || rule.name || rule.id}"`);
  else appendAudit(req, "automation", `adjusted settings for automation "${rule.label || rule.name || rule.id}"`);
  res.json({ source: "server", automation: publicAutomations().find((a) => a.id === rule.id) });
});
app.post("/integrations/odoo/automations/run", async (req, res) => {
  // Was ungated AND audited as the caller — an unauthorized actor could write their own name into the
  // audit trail as having run the firm's automations.
  if (settingsAdministratorOnly(req, res)) return;
  if (rejectScanTrigger(req, res)) return;
  await runAutomations();
  appendAudit(req, "automation", "ran all automations now");
  res.json({ source: "server", ok: true, automations: publicAutomations(), unread: notifications.filter((n) => !n.read).length });
});

// ── Native task recurrence (Part B: completion-triggered, Odoo's own mechanism) ──
app.patch("/integrations/odoo/tasks/:id/recurrence", async (req, res) => {
  if (!req.__routeAuthorityRecurrenceEnvironmentChecked && rejectNonTestServerWrite(res)) return;
  if (!req.__routeAuthorityRecurrenceEnvironmentChecked && rejectReadOnlyOdooWrite(res)) return;
  const taskId = Number(req.params.id);
  if (!Number.isFinite(taskId)) { res.status(400).json({ error: "A valid task ID is required." }); return; }
  // STAGE 2. This route writes task SETTINGS and had no authorization of any kind — the two guards
  // above are environment kill-switches, not authority — so any authenticated staff account could flip
  // recurrence on any task in the firm. It is the weakest member of the task-settings class and is
  // gated here on authority alone: adding a capability requirement would change the capability model,
  // which Stage 2 explicitly does not do. That it holds NO capability gate at all is recorded as a
  // follow-up rather than silently invented here.
  if (req.__routeAuthorityRecurrenceTaskId !== taskId && await rejectUnlessMayEditTask(req, res, taskId)) return;
  try {
    if (!req.body?.enabled) {
      await executeOdoo("project.task", "write", [[taskId], { recurring_task: false }]);
      res.json({ source: "Odoo", ok: true, recurring: false });
      return;
    }
    const interval = Math.max(1, Math.min(99, Number(req.body?.repeatInterval) || 1));
    const unit = ["day", "week", "month", "year"].includes(req.body?.repeatUnit) ? req.body.repeatUnit : "month";
    await executeOdoo("project.task", "write", [[taskId], { recurring_task: true, repeat_interval: interval, repeat_unit: unit, repeat_type: "forever" }]);
    res.json({ source: "Odoo", ok: true, recurring: true, repeatInterval: interval, repeatUnit: unit });
  } catch (error) {
    console.error("Set task recurrence failed:", error.message);
    res.status(502).json({ error: "Unable to update task recurrence. (Odoo recurrence fields may differ on this version.)" });
  }
});

// ── Monthly engagements (term + milestones) ─────────────────────────────────
// A won recurring contract becomes ONE lasting project (client·service) whose TERM is set by staff at
// win (duration in months). Each month of the term is a project.milestone = that month's "closing".
// Milestones for the whole term are created up front (so the tracker shows the full term); the month's
// template TASKS are materialized for past/current months and linked to their milestone via milestone_id
// (future months stay scheduled). A milestone is "closed" (is_reached) once its month's work is done.
// Distinct from the legacy per-period generator above, which spins a brand-new project each period.
const ENGAGEMENTS_PATH = path.join(DATA_DIR, "engagements.json");
const ENGAGEMENT_RECOVERY_PATH = path.join(DATA_DIR, "engagement-project-recovery.json");
const ENGAGEMENT_RECOVERY_STATE_PATH = path.join(DATA_DIR, "engagement-project-recovery-state.json");
const ENGAGEMENT_RECOVERY_VERSION = 1;
let engagements = [];
try { if (fs.existsSync(ENGAGEMENTS_PATH)) engagements = JSON.parse(fs.readFileSync(ENGAGEMENTS_PATH, "utf8")) || []; } catch (err) { console.error("Failed to load engagements:", err.message); }
let engagementProjectRecovery = [];
let engagementRecoveryIntegrity = { available: false, code: "ENGAGEMENT_RECOVERY_UNINITIALIZED", reason: "recovery storage has not been initialized" };
let engagementSeq = engagements.reduce((m, e) => Math.max(m, Number(e.id) || 0), 0);
function saveEngagements() { return writeStoreFile(ENGAGEMENTS_PATH, engagements, { atomic: true }); }
function persistEngagementsOrThrow(reason) {
  if (!saveEngagements()) throw new Error(`Unable to persist engagement state (${reason}).`);
}

// ══ NEW CRM ROUNDS 4a + 4b: CRM DELIVERY ROWS IN THE SHARED PROJECT CREATOR (plan r4 §2.1-§2.2) ═════════════
//
// ONE OPT-IN TEST. A delivery row written by the CRM handover carries origin "crm". The seven live VAT rows, and
// every row the old CRM wrote, have no `origin` key, so every gate below is false for them and they run the code
// they ran before: the same Odoo calls, the same values in the same key order, and no call added. A CRM row gets a
// strict template by id (C2), one-time dates and a marker on its project (C3, C4), its stored Project Manager (C5),
// a claim that every write runs under (C6), ids that are never reissued (C7), strict stages (C8), a company-checked
// auto-assign (C9), and an outcome instead of a console line (C1).
//
// PLACEMENT: here, outside the CRM block, as function declarations. `crmRecords` is a `let` declared further down,
// so these read it only when they are called, never while the file loads.
function isCrmDeliveryRow(eng) { return Boolean(eng) && eng.origin === "crm"; }
function deliveryError(code, message) { const e = new Error(message); e.code = code; return e; }
function deliveryRowById(id) {
  const key = asPositiveId(id);
  return key ? engagements.find((row) => Number(row?.id) === key) || null : null;
}
// The answers the delivery-row routes (PUT, DELETE, /materialize) give for a CRM row (C6; Q63, Q85). Their texts
// are the CRM_ERRORS entries of the same codes (shared/crm-vocabulary.mjs).
function crmDeliveryRowRefusal(res, status, code, extra = {}) {
  res.status(status).json({ code, error: CRM_ERRORS[code], ...extra });
}

// C7 · DELIVERY IDS ARE NEVER REISSUED. engagementSeq above is the largest SURVIVING id, DELETE leaves a row's
// recovery checkpoint behind, and boot re-links a checkpoint by id: a reissued id could inherit a deleted row's
// project. CRM ids come from a persisted high-water mark instead. The file does not exist until the first CRM
// allocation, so until then the max() below changes nothing; older builds ignore the file.
const ENGAGEMENT_SEQUENCE_PATH = path.join(DATA_DIR, "engagement-sequence.json");
let engagementIdMark = 0;
let engagementIdMarkUnavailable = null; // a reason while the file cannot be used: CRM allocation is refused
(function loadEngagementIdMark() {
  if (!fs.existsSync(ENGAGEMENT_SEQUENCE_PATH)) return;
  let parsed = null;
  try { parsed = JSON.parse(fs.readFileSync(ENGAGEMENT_SEQUENCE_PATH, "utf8")); } catch { engagementIdMarkUnavailable = "the file is not valid JSON"; return; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Number.isSafeInteger(parsed.highWater) || parsed.highWater < 1) {
    engagementIdMarkUnavailable = "the file does not hold a positive highWater";
    return;
  }
  engagementIdMark = parsed.highWater;
})();
engagementSeq = Math.max(engagementSeq, engagementIdMark);
if (engagementIdMarkUnavailable) {
  console.error(`[crm] engagement-sequence.json is unavailable (${engagementIdMarkUnavailable}): no CRM delivery row id is issued until it is repaired.`);
}
// The next CRM delivery id, or null. The raised mark is on disk before the id is used (the account-sequence rule).
// engagementSeq is raised in step with the mark (the old CRM's ++engagementSeq writer was retired in round 7).
function allocateDeliveryEngagementId() {
  if (engagementIdMarkUnavailable) return null;
  const rowsMax = engagements.reduce((max, row) => Math.max(max, Number(row?.id) || 0), 0);
  const ledgerMax = engagementProjectRecovery.reduce((max, row) => Math.max(max, Number(row?.engagementId) || 0), 0);
  const crmMax = crmRecords.reduce((max, r) => Math.max(max, r?.kind === "engagement" ? Number(r?.handover?.deliveryEngagementId) || 0 : 0), 0);
  const next = Math.max(engagementIdMark, engagementSeq, rowsMax, ledgerMax, crmMax) + 1;
  if (!Number.isSafeInteger(next)) return null;
  if (!writeStoreFile(ENGAGEMENT_SEQUENCE_PATH, { highWater: next }, { atomic: true })) return null;
  engagementIdMark = next;
  engagementSeq = Math.max(engagementSeq, next);
  return next;
}

// C6 · THE DELIVERY-ROW CLAIM. In memory and taken synchronously, so it is race-free in this one process; a restart
// drops every claim along with the attempts that held them. The core asserts it (requireCrmDeliveryWrite is the
// first thing ensureEngagementProject does for a CRM row), so no path creates or reconciles a CRM row's project
// without the claim AND an open CRM scope naming the row.
const deliveryRowClaims = new Map(); // id -> { token, report: { skippedAssignees, assigneesUnverified } }
function claimDeliveryRow(id) {
  const key = asPositiveId(id);
  if (!key || deliveryRowClaims.has(key)) return null;
  const token = Symbol(`delivery-row-${key}`);
  deliveryRowClaims.set(key, { token, report: { skippedAssignees: [], assigneesUnverified: false } });
  return token;
}
function releaseDeliveryRow(id, token) {
  const key = asPositiveId(id);
  if (key && token && deliveryRowClaims.get(key)?.token === token) deliveryRowClaims.delete(key);
}
function deliveryRowClaimHeld(id, token) {
  const key = asPositiveId(id);
  return Boolean(key && token && deliveryRowClaims.get(key)?.token === token);
}
function deliveryRowReport(id) { return deliveryRowClaims.get(asPositiveId(id))?.report || null; }
function requireCrmDeliveryWrite(eng) {
  const id = asPositiveId(eng?.id);
  if (!id || !deliveryRowClaims.has(id) || Number(crmOdooScope.getStore()?.deliveryEngagementId) !== id) {
    throw deliveryError("DELIVERY_ROW_NOT_CLAIMED", `Delivery row ${eng?.id} is written only under its CRM claim and scope.`);
  }
}
// The scope /materialize and the monthly job open for a CRM row that already has its project: tasks and
// milestones for that project only; no project and no partner may be created.
function deliveryRowScope(eng) {
  return { companyId: Number(eng.companyId), partnerId: Number(eng.clientId), pmUid: Number(eng.managerId),
    deliveryEngagementId: Number(eng.id), projectId: asPositiveId(eng.projectId), projectMarker: null,
    allowProjectCreate: false, allowPartnerCreate: false, createdProjectIds: [], created: { project: 0, partner: 0 } };
}

// C2 · STRICT TEMPLATE, CRM rows only (Q79). A CRM row names its template by the round-1b permanent id. A missing,
// duplicated or empty template is a refusal naming the service, never the first template; a `cloneOf` must lead to
// a template that exists. Later builds accept an archived template, so archiving a service does not stop a running
// retainer; the handover asks for allowArchived:false only while nothing has been delivered.
function strictTemplateById(templateId, { allowArchived = true } = {}) {
  const template = crmTemplateById(templateId);
  if (!template) return { ok: false, code: "TEMPLATE_MISSING" };
  if (template.archived && !allowArchived) return { ok: false, code: "TEMPLATE_ARCHIVED" };
  const resolved = template.cloneOf ? projectTemplates.find((item) => item && item.name === template.cloneOf) || null : template;
  const taskCount = resolved && resolved.stages && typeof resolved.stages === "object"
    ? Object.values(resolved.stages).reduce((sum, tasks) => sum + (Array.isArray(tasks) ? tasks.length : 0), 0)
    : 0;
  if (!taskCount) return { ok: false, code: "TEMPLATE_MISSING" };
  return { ok: true, template, resolved };
}
function strictEngagementTemplate(eng) {
  const found = strictTemplateById(eng?.templateId);
  if (!found.ok) throw deliveryError("TEMPLATE_MISSING", `No usable service template for "${eng?.service}": one has to be written before this can be delivered.`);
  return found.resolved;
}
function engagementTemplateOverride(eng) { return isCrmDeliveryRow(eng) ? strictEngagementTemplate(eng) : null; }
// The options only a CRM row adds to createTemplateTasks, appended LAST at both call sites; {} for every other row.
function crmTaskOptions(eng) {
  if (!isCrmDeliveryRow(eng)) return {};
  return { template: strictEngagementTemplate(eng), strictStages: true, autoAssignCompanyId: Number(eng.companyId),
    assignReport: deliveryRowReport(eng.id),
    ...(eng.type === "one_time" ? { deadlineStart: eng.startDate, deadlineEnd: eng.endDate } : {}) };
}

// C10 · CRM DELIVERY ROWS. A row is found by its back-reference to the CRM engagement, never by a stored id alone.
function crmDeliveryRowFor(crmEngagementId) {
  const id = asPositiveId(crmEngagementId);
  if (!id) return null;
  return engagements.find((row) => isCrmDeliveryRow(row) && Number(row.crmEngagementId) === id) || null;
}
// Q73: a delivery that already runs for this partner and service, or null. A legacy row (it has no templateId)
// matches by the exact service name; a CRM row matches by template id, is never this engagement's own, and blocks
// only while its CRM engagement is live, because CRM rows are never set "completed" when their engagement ends.
function existingDeliveryFor({ partnerId, templateId, templateName, exceptCrmEngagementId } = {}) {
  const partner = asPositiveId(partnerId);
  if (!partner) return null;
  const except = asPositiveId(exceptCrmEngagementId);
  const crmEngagementLive = (id) => {
    const record = crmRecords.find((r) => r?.kind === "engagement" && r.id === Number(id));
    return Boolean(record) && CRM_LIVE_STATES.includes(record.state);
  };
  return engagements.find((row) => {
    if (!row || row.status === "completed" || Number(row.clientId) !== partner) return false;
    if (!isCrmDeliveryRow(row)) return typeof templateName === "string" && templateName.length > 0 && row.service === templateName;
    return isTemplateId(templateId) && row.templateId === templateId && Number(row.crmEngagementId) !== except
      && crmEngagementLive(row.crmEngagementId);
  }) || null;
}
// One new CRM delivery row (built by crmDeliveryRowFields): origin "crm", no leadId key, a positive id no row uses,
// one row per CRM engagement, pending with no project. Pushed, persisted, and taken out again if the write fails.
function insertCrmDeliveryRow(row) {
  if (!row || typeof row !== "object" || Array.isArray(row) || !isCrmDeliveryRow(row)
    || Object.prototype.hasOwnProperty.call(row, "leadId") || row.status !== "pending" || asPositiveId(row.projectId)
    || asPositiveId(row.id) !== row.id || !asPositiveId(row.crmEngagementId) || crmDeliveryRowFor(row.crmEngagementId)
    || !["retainer", "one_time"].includes(row.type) || !isTemplateId(row.templateId)
    || typeof row.service !== "string" || !row.service || typeof row.projectMarker !== "string" || !row.projectMarker
    || !asPositiveId(row.clientId) || !asPositiveId(row.companyId) || !asPositiveId(row.managerId) || !asPositiveId(row.projectManagerAccountId)) {
    return { ok: false, code: "DELIVERY_ROW_INVALID" };
  }
  if (engagements.some((existing) => Number(existing?.id) === row.id)) return { ok: false, code: "DELIVERY_ID_TAKEN" };
  engagements.push(row);
  if (!saveEngagements()) {
    const at = engagements.indexOf(row);
    if (at >= 0) engagements.splice(at, 1);
    return { ok: false, code: "SAVE_FAILED" };
  }
  engagementSeq = Math.max(engagementSeq, row.id);
  return { ok: true, row };
}

// C11 · A row's Project Manager changes only under its claim and only before its project exists (a retry with a
// different PM); once a project exists the PM is locked. One persisted write, restored on failure.
function setCrmDeliveryRowManager(id, claimToken, { managerId, projectManagerAccountId } = {}) {
  const row = deliveryRowById(id);
  if (!row || !isCrmDeliveryRow(row)) return { ok: false, code: "DELIVERY_ROW_INVALID" };
  if (!deliveryRowClaimHeld(row.id, claimToken)) return { ok: false, code: "DELIVERY_ROW_NOT_CLAIMED" };
  if (row.status !== "pending" || asPositiveId(row.projectId)) return { ok: false, code: "PM_LOCKED" };
  const uid = asPositiveId(managerId);
  const accountId = asPositiveId(projectManagerAccountId);
  if (!uid || !accountId) return { ok: false, code: "DELIVERY_ROW_INVALID" };
  const prior = { managerId: row.managerId, projectManagerAccountId: row.projectManagerAccountId };
  row.managerId = uid;
  row.projectManagerAccountId = accountId;
  if (saveEngagements()) return { ok: true };
  Object.assign(row, prior);
  return { ok: false, code: "SAVE_FAILED" };
}

// C4 · ADOPTION. A project found by the CRM marker (a create that committed in Odoo and then failed here) becomes
// the row's project through the same checkpoint and commit a create goes through. No Odoo write. Throws a coded
// error on refusal; returns the row's project id.
function adoptCrmDeliveryProject(eng, projectId, claimToken) {
  const row = deliveryRowById(eng && typeof eng === "object" ? eng.id : eng);
  if (!row || !isCrmDeliveryRow(row)) throw deliveryError("NOT_A_CRM_ROW", `Engagement ${eng?.id ?? eng} is not a CRM delivery row.`);
  if (!deliveryRowClaimHeld(row.id, claimToken)) throw deliveryError("DELIVERY_ROW_NOT_CLAIMED", `Delivery row ${row.id} is not claimed by this attempt.`);
  if (asPositiveId(row.projectId)) return Number(row.projectId);
  const id = asPositiveId(projectId);
  if (!id) throw deliveryError("PROJECT_INVALID", "An adopted project needs a positive id.");
  requireEngagementRecoveryIntegrity();
  checkpointCreatedEngagementProject(row.id, id);
  row.projectId = id;
  persistEngagementsOrThrow(`adopted project ${id} for engagement ${row.id}`);
  return id;
}

// C1 · ACTIVATE ONE CRM ROW BY ID, AND SAY WHAT HAPPENED. The old CRM's lead-keyed activation was retired in round 7.
// The template is checked before any Odoo write, an incomplete task batch is a failure, and the project is
// read back BEFORE the row turns active, so /materialize and the monthly job never feed a row whose project is wrong.
// No notification and no audit entry here: the handover records the outcome with the session actor.
//   -> { ok:true, projectId, projectCreated, tasks:{ created, expected, periods|null }, assignment:{ skippedAssignees, assigneesUnverified } }
//   -> { ok:false, code, message, step:"template"|"project"|"tasks"|"store", projectId|null }
async function activateCrmDeliveryRow(engagementId, claimToken, { uptoYm } = {}) {
  const eng = deliveryRowById(engagementId);
  const currentProjectId = () => asPositiveId(eng?.projectId);
  const refuse = (code, message) => ({ ok: false, code, message, step: "store", projectId: currentProjectId() });
  if (!eng) return refuse("DELIVERY_ROW_MISSING", `Delivery row ${engagementId} does not exist.`);
  if (!isCrmDeliveryRow(eng)) return refuse("NOT_A_CRM_ROW", `Delivery row ${eng.id} is not a CRM delivery row.`);
  if (!deliveryRowClaimHeld(eng.id, claimToken)) return refuse("DELIVERY_ROW_NOT_CLAIMED", `Delivery row ${eng.id} is not claimed by this attempt.`);
  if (eng.status !== "pending" && eng.status !== "active") return refuse("DELIVERY_ROW_STATE", `Delivery row ${eng.id} is ${eng.status}.`);
  const priorStatus = eng.status;
  const projectBefore = currentProjectId();
  let phase = "store";
  try {
    requireEngagementRecoveryIntegrity();
    phase = "template";
    const template = strictEngagementTemplate(eng);
    phase = "materialize";
    let tasks;
    if (eng.type === "one_time") {
      let result;
      try { result = await materializeOneTimeEngagement(eng); }
      catch (error) {
        // materializeOneTimeEngagement already refuses an incomplete batch; name it as one.
        if (!error?.code && /^One-time engagement \d+ (has a non-canonical task batch|task materialization was incomplete)/.test(String(error?.message))) error.code = "TASKS_INCOMPLETE";
        throw error;
      }
      tasks = { created: result.createdTasks, expected: expectedMonthlyTemplateTasks(eng.service, template).length, periods: null };
    } else {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(eng.termStart || ""))) throw deliveryError("TERM_INVALID", `Delivery row ${eng.id} has no valid start month.`);
      const current = ymCurrent();
      const result = await materializeEngagement(eng, uptoYm ?? (eng.termStart > current ? eng.termStart : current)); // Q77
      const incomplete = result.batches.filter((batch) => batch.state !== "complete");
      if (!result.batches.length || incomplete.length) {
        throw deliveryError("TASKS_INCOMPLETE", incomplete.length ? incomplete.map((batch) => `${batch.period}: ${batch.state}`).join(", ") : "no period was due");
      }
      tasks = { created: result.createdTasks, expected: result.batches.reduce((sum, batch) => sum + (Number(batch.expectedCount) || 0), 0),
        periods: result.batches.map((batch) => batch.period) };
    }
    phase = "readback";
    const projectId = currentProjectId();
    const rows = await executeOdoo("project.project", "read", [[projectId]], { fields: ["company_id", "partner_id", "user_id", "active"] });
    const project = Array.isArray(rows) ? rows[0] : null;
    const many2oneId = (value) => (Array.isArray(value) ? Number(value[0]) : Number(value) || null);
    if (!project || many2oneId(project.company_id) !== Number(eng.companyId) || many2oneId(project.partner_id) !== Number(eng.clientId)
      || many2oneId(project.user_id) !== Number(eng.managerId) || project.active !== true) {
      saveEngagements(); // the progress is kept; the row stays as it was, so nothing else feeds it
      return { ok: false, code: "PROJECT_MISMATCH", message: `Project ${projectId} does not have this row's company, client and Project Manager, or is archived.`,
        step: "project", projectId };
    }
    phase = "store";
    eng.status = "active";
    persistEngagementsOrThrow(`CRM activation of delivery row ${eng.id}`);
    finalizeEngagementProjectCheckpoint(eng);
    const report = deliveryRowReport(eng.id);
    return { ok: true, projectId, projectCreated: !projectBefore && Boolean(projectId), tasks,
      assignment: { skippedAssignees: [...(report?.skippedAssignees || [])], assigneesUnverified: Boolean(report?.assigneesUnverified) } };
  } catch (error) {
    eng.status = priorStatus;
    if (currentProjectId()) saveEngagements(); // keep the project id and any complete periods on disk
    const step = phase === "materialize" ? (currentProjectId() ? "tasks" : "project") : phase === "readback" ? "project" : phase;
    const code = !error?.isAxiosError && typeof error?.code === "string" && error.code ? error.code : "ODOO_WRITE_FAILED";
    return { ok: false, code, message: String(error?.message || error).slice(0, 512), step, projectId: currentProjectId() };
  }
}
function validEngagementRecoveryRows(value) {
  if (!Array.isArray(value)) return false;
  const engagementIds = new Set();
  for (const row of value) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return false;
    if (!Number.isInteger(row.engagementId) || row.engagementId <= 0 || !Number.isInteger(row.projectId) || row.projectId <= 0) return false;
    if (row.action !== "reuse-created-project" || typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt))) return false;
    if (engagementIds.has(row.engagementId)) return false;
    engagementIds.add(row.engagementId);
  }
  return true;
}
function validEngagementRecoveryState(value) {
  return Boolean(value && !Array.isArray(value) && value.version === ENGAGEMENT_RECOVERY_VERSION && value.initialized === true);
}
function markEngagementRecoveryUnavailable(code, reason) {
  engagementRecoveryIntegrity = { available: false, code, reason };
  console.error(`[engagement-recovery] unavailable: ${code} — ${reason}. No engagement generation will run.`);
}
function initializeEngagementRecoveryStorage() {
  const stateExists = fs.existsSync(ENGAGEMENT_RECOVERY_STATE_PATH);
  const ledgerExists = fs.existsSync(ENGAGEMENT_RECOVERY_PATH);
  let state = null; let ledger = null;
  if (stateExists) {
    try { state = JSON.parse(fs.readFileSync(ENGAGEMENT_RECOVERY_STATE_PATH, "utf8")); }
    catch (_) { markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_STATE_INVALID", "the recovery initialization state is unreadable or malformed"); return; }
    if (!validEngagementRecoveryState(state)) { markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_STATE_INVALID", "the recovery initialization state has an invalid schema"); return; }
  }
  if (ledgerExists) {
    try { ledger = JSON.parse(fs.readFileSync(ENGAGEMENT_RECOVERY_PATH, "utf8")); }
    catch (_) { markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_LEDGER_INVALID", "the recovery ledger is unreadable or malformed"); return; }
    if (!validEngagementRecoveryRows(ledger)) { markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_LEDGER_INVALID", "the recovery ledger has an invalid schema"); return; }
  }
  if (stateExists && !ledgerExists) {
    markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_LEDGER_MISSING", "initialized recovery storage is missing its ledger");
    return;
  }
  if (!stateExists) {
    // The marker is committed first. A crash before the empty ledger lands is therefore distinguishable
    // from a genuine first boot and fails closed on restart instead of silently initializing again.
    const initialState = { version: ENGAGEMENT_RECOVERY_VERSION, initialized: true };
    if (!writeStoreFile(ENGAGEMENT_RECOVERY_STATE_PATH, initialState, { atomic: true })) {
      markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_INITIALIZATION_FAILED", "the recovery initialization state could not be persisted");
      return;
    }
    if (!ledgerExists && !writeStoreFile(ENGAGEMENT_RECOVERY_PATH, [], { atomic: true })) {
      markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_INITIALIZATION_FAILED", "the validated empty recovery ledger could not be persisted");
      return;
    }
    ledger = ledger || [];
  }
  engagementProjectRecovery = ledger || [];
  engagementRecoveryIntegrity = { available: true, code: "ENGAGEMENT_RECOVERY_OK", reason: engagementProjectRecovery.length ? "valid recovery checkpoints loaded" : "validated empty recovery ledger loaded" };
}
function engagementRecoveryError() {
  const error = new Error(`Engagement materialization is unavailable: ${engagementRecoveryIntegrity.reason}.`);
  error.code = engagementRecoveryIntegrity.code;
  return error;
}
function requireEngagementRecoveryIntegrity() {
  if (!engagementRecoveryIntegrity.available) throw engagementRecoveryError();
}
function sendEngagementRecoveryUnavailable(res, error = engagementRecoveryError()) {
  res.status(503).json({ error: error.message, code: error.code || engagementRecoveryIntegrity.code });
}
function saveEngagementProjectRecovery() {
  if (!engagementRecoveryIntegrity.available) return false;
  if (writeStoreFile(ENGAGEMENT_RECOVERY_PATH, engagementProjectRecovery, { atomic: true })) return true;
  markEngagementRecoveryUnavailable("ENGAGEMENT_RECOVERY_LEDGER_WRITE_FAILED", "the recovery ledger could not be persisted");
  return false;
}
function checkpointCreatedEngagementProject(engagementId, projectId) {
  engagementProjectRecovery = engagementProjectRecovery.filter((row) => Number(row.engagementId) !== Number(engagementId));
  engagementProjectRecovery.push({
    engagementId: Number(engagementId), projectId: Number(projectId),
    action: "reuse-created-project", createdAt: new Date().toISOString(),
  });
  if (!saveEngagementProjectRecovery()) throw new Error("Unable to persist the newly created project recovery checkpoint.");
}
function clearEngagementProjectCheckpoint(engagementId, projectId) {
  const next = engagementProjectRecovery.filter((row) => !(
    Number(row.engagementId) === Number(engagementId) && Number(row.projectId) === Number(projectId)
  ));
  if (next.length === engagementProjectRecovery.length) return true;
  const previous = engagementProjectRecovery;
  engagementProjectRecovery = next;
  if (saveEngagementProjectRecovery()) return true;
  engagementProjectRecovery = previous;
  return false;
}
function engagementProjectCheckpoint(eng) {
  return engagementProjectRecovery.find((row) => Number(row.engagementId) === Number(eng.id) && Number(row.projectId) === Number(eng.projectId)) || null;
}
function finalizeEngagementProjectCheckpoint(eng) {
  if (!engagementProjectCheckpoint(eng)) return true;
  if (clearEngagementProjectCheckpoint(eng.id, eng.projectId)) return true;
  console.error(`Engagement ${eng.id} is complete, but project ${eng.projectId}'s recovery checkpoint could not be pruned.`);
  return false;
}
initializeEngagementRecoveryStorage();
// Recovery is local and deterministic: no Odoo call occurs at boot. A checkpoint is written immediately
// after project.project.create and before any milestone/task write. If the engagement-store commit was
// interrupted, this repairs the stable link first; reconciliation can then search/reuse the milestone.
if (engagementRecoveryIntegrity.available) {
  for (const recovery of engagementProjectRecovery) {
    const eng = engagements.find((row) => Number(row.id) === Number(recovery.engagementId));
    if (eng && !Number(eng.projectId) && Number(recovery.projectId)) eng.projectId = Number(recovery.projectId);
  }
  const locallyRecoveredProjectKeys = new Set(engagementProjectRecovery.filter((recovery) => {
    const eng = engagements.find((row) => Number(row.id) === Number(recovery.engagementId));
    return eng && Number(eng.projectId) === Number(recovery.projectId);
  }).map((row) => `${Number(row.engagementId)}:${Number(row.projectId)}`));
  if (locallyRecoveredProjectKeys.size) {
    if (saveEngagements()) {
      console.log(`Recovered ${locallyRecoveredProjectKeys.size} engagement project ID checkpoint(s); provenance is retained until reconciliation is durably complete.`);
    } else {
      console.error("Engagement project recovery checkpoints remain pending because engagements.json could not be persisted.");
    }
  }
}

// ── BACKFILL: seed project-managers.json from the engagements that created the projects ──────────
// Runs here rather than beside the store definition because `engagements` is the seed and only exists
// from the line above.
//
// SEEDED FROM eng.managerId, NEVER FROM project.user_id. On any project where an owner was assigned,
// user_id is ALREADY the owner — seeding from it would record the owner as the manager on exactly the
// projects this stage exists to fix, silently and with no way to tell afterwards which entries are
// wrong. eng.managerId is the durable original, untouched by the owner assignment that overwrote
// user_id.
//
// IDEMPOTENT THREE WAYS: the ledger runs it once per DATA_DIR; the write below only fills keys that are
// ABSENT, so a manually corrected managerId is never overwritten and a re-run with a lost ledger is
// still a no-op; and runStoreMigrationOnce records the marker only after persist() confirms the write.
//
// It reports seeded / skipped / total and names the skipped ids. A backfill that seeds 3 of 7 and
// reports "done" is the failure that matters here — the same reason a harness proves the hole before
// claiming to close it.
runStoreMigrationOnce(
  "seed-project-managers-from-engagements",
  () => {
    const withProject = engagements.filter((e) => Number(e.projectId));
    const skipped = [];
    let seeded = 0;
    for (const eng of withProject) {
      const key = String(Number(eng.projectId));
      const managerId = Number(eng.managerId);
      if (projectManagers[key] !== undefined) { skipped.push(`${key}(already set)`); continue; }
      if (!Number.isFinite(managerId) || !managerId) { skipped.push(`${key}(engagement has no managerId)`); continue; }
      projectManagers[key] = managerId;
      seeded += 1;
    }
    // Engagements that never materialised have no project to key on — expected, not a failure.
    const noProject = engagements.length - withProject.length;
    console.log(
      `[migration] seed-project-managers: seeded ${seeded}, skipped ${skipped.length}, ` +
      `total engagements-with-a-project ${withProject.length} (of ${engagements.length}; ${noProject} not yet materialised)`
    );
    if (skipped.length) console.log(`[migration] seed-project-managers: skipped -> ${skipped.join(", ")}`);
    return true;
  },
  saveProjectManagers,
  { backupPaths: [PROJECT_MANAGERS_PATH] }
);

// "YYYY-MM" period helpers (period months are calendar months, compared as strings).
function ymCurrent() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 7); }
function ymAdd(ym, n) {
  const [y, m] = String(ym).split("-").map(Number);
  const d = new Date(Date.UTC(y, (m - 1) + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function ymLabel(ym) {
  const [y, m] = String(ym).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}
// Closing deadline = last day of the period month + offset days (firms close a few days into the next month).
function closingDeadline(ym, offsetDays = 7) {
  const [y, m] = String(ym).split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0)); // day 0 of month index m == last day of month m (1-based)
  d.setUTCDate(d.getUTCDate() + Math.max(0, Number(offsetDays) || 0));
  return d.toISOString().slice(0, 10);
}
// Period months of a term. Monthly cadence = every month; quarterly = every 3rd; yearly = every 12th.
function engagementPeriods(eng) {
  if (eng.type === "one_time") return []; // one-time deals deliver via their own project — no monthly closings
  if (!eng.termStart) return []; // pending engagement — term (start) is set at onboarding
  const start = String(`${eng.termStart}-01`).slice(0, 7);
  const step = eng.cadence === "yearly" ? 12 : eng.cadence === "quarterly" ? 3 : 1;
  if (eng.ongoing) {
    // No fixed end: roll periods from the start through a 2-period look-ahead past the current month.
    const horizon = ymAdd(ymCurrent() > start ? ymCurrent() : start, step * 2);
    const out = []; let ym = start; let guard = 0;
    while (ym <= horizon && guard++ < 600) { out.push(ym); ym = ymAdd(ym, step); }
    return out;
  }
  const months = Math.max(1, Math.min(120, Number(eng.durationMonths) || 1));
  const n = Math.ceil(months / step);
  const out = [];
  for (let i = 0; i < n; i++) out.push(ymAdd(start, i * step));
  return out;
}
function closingName(ym, cadence) { const kind = cadence === "yearly" ? "Annual" : cadence === "quarterly" ? "Quarterly" : "Monthly"; return `${ymLabel(ym)} — ${kind} Closing`; }

function monthlyTemplateTaskKey(stageName, taskName) {
  return JSON.stringify([
    neutraliseRecordValue("project.task.type", "name", String(stageName || "")),
    neutraliseRecordValue("project.task", "name", String(taskName || "")),
  ]);
}

// `strictTemplate` is engagementTemplateOverride(eng): the CRM row's template by id, or null (every other row).
function expectedMonthlyTemplateTasks(templateName, strictTemplate = null) {
  const template = strictTemplate || resolvedProjectTemplate(templateName);
  const expected = [];
  for (const [stageName, tasks] of Object.entries(template.stages || {})) {
    for (const task of Array.isArray(tasks) ? tasks : []) {
      const taskObj = typeof task === "string" ? { name: task, requires: REQ_MSG } : task;
      const requires = REQ_TYPES.includes(taskObj.requires) ? taskObj.requires : REQ_MSG;
      const name = `${REQUIREMENT_BADGE[requires] || REQUIREMENT_BADGE[REQ_MSG]} ${taskObj.name}`;
      expected.push({
        stageName: neutraliseRecordValue("project.task.type", "name", String(stageName || "")),
        name: neutraliseRecordValue("project.task", "name", String(name || "")),
        key: monthlyTemplateTaskKey(stageName, name),
      });
    }
  }
  return expected;
}

function classifyMonthlyTaskBatch(expected, actual) {
  const expectedCounts = new Map();
  const actualCounts = new Map();
  for (const row of expected) expectedCounts.set(row.key, (expectedCounts.get(row.key) || 0) + 1);
  for (const row of actual) actualCounts.set(row.key, (actualCounts.get(row.key) || 0) + 1);
  const remaining = new Map(actualCounts);
  const missing = [];
  for (const row of expected) {
    const count = remaining.get(row.key) || 0;
    if (count) remaining.set(row.key, count - 1);
    else missing.push(row);
  }
  const duplicates = [];
  for (const [key, count] of actualCounts) {
    const excess = count - (expectedCounts.get(key) || 0);
    if (excess > 0 && expectedCounts.has(key)) {
      const rows = actual.filter((row) => row.key === key).slice(expectedCounts.get(key));
      duplicates.push(...rows.map((row) => ({ ...row, reason: "duplicate", duplicateCount: excess })));
    }
  }
  const unexpected = actual.filter((row) => !expectedCounts.has(row.key)).map((row) => ({ ...row, reason: "unexpected" }));
  const state = actual.length === 0
    ? "zero"
    : duplicates.length
      ? "duplicate"
      : unexpected.length
        ? "unexpected"
        : missing.length
          ? "partial"
          : "complete";
  return {
    state, expectedCount: expected.length, existingCount: actual.length,
    expected: expected.map((row) => ({ ...row })), tasks: actual.map((row) => ({ ...row })),
    missing, duplicates, unexpected,
  };
}

async function inspectEngagementPeriod(eng, ym) {
  requireEngagementRecoveryIntegrity();
  const expected = expectedMonthlyTemplateTasks(eng.service, engagementTemplateOverride(eng));
  if (!Number(eng.projectId)) {
    return {
      period: ym, state: "zero", expectedCount: expected.length, existingCount: 0,
      expected, tasks: [], missing: expected, duplicates: [], unexpected: [], milestoneIds: [],
      project: { id: null, disposition: "planned" },
      milestone: { id: null, name: closingName(ym, eng.cadence), disposition: "planned" },
      planned: { createProject: true, createMilestone: true, createTasks: expected.map(({ stageName, name }) => ({ stageName, name })) },
    };
  }
  const milestoneName = closingName(ym, eng.cadence);
  const milestones = await executeOdoo("project.milestone", "search_read", [
    [["project_id", "=", Number(eng.projectId)], ["name", "=", milestoneName]],
  ], { fields: ["id", "name"], limit: 50 });
  if (!milestones.length) {
    return {
      period: ym, state: "zero", expectedCount: expected.length, existingCount: 0,
      expected, tasks: [], missing: expected, duplicates: [], unexpected: [], milestoneIds: [],
      project: { id: Number(eng.projectId), disposition: "reused" },
      milestone: { id: null, name: milestoneName, disposition: "planned" },
      planned: { createProject: false, createMilestone: true, createTasks: expected.map(({ stageName, name }) => ({ stageName, name })) },
    };
  }
  const milestoneIds = milestones.map((row) => Number(row.id)).filter(Number.isFinite);
  const tasks = await executeOdoo("project.task", "search_read", [
    [["milestone_id", "in", milestoneIds]],
  ], { fields: ["id", "name", "stage_id", "milestone_id"], limit: 2000 });
  const actual = tasks.map((task) => ({
    id: Number(task.id),
    name: denyRecordControls(String(task.name || "")),
    stageName: denyRecordControls(odooName(task.stage_id)),
    milestoneId: Number(Array.isArray(task.milestone_id) ? task.milestone_id[0] : task.milestone_id) || null,
    key: monthlyTemplateTaskKey(odooName(task.stage_id), task.name),
  }));
  const batch = classifyMonthlyTaskBatch(expected, actual);
  if (milestoneIds.length > 1) batch.state = "duplicate";
  return {
    period: ym, ...batch, milestoneIds,
    project: { id: Number(eng.projectId), disposition: "reused" },
    milestone: {
      id: milestoneIds.length === 1 ? milestoneIds[0] : null,
      name: milestoneName,
      disposition: milestoneIds.length === 1 ? "reused" : "duplicate",
      ids: milestoneIds,
    },
    planned: {
      createProject: false,
      createMilestone: false,
      createTasks: milestoneIds.length > 1 ? [] : batch.missing.map(({ stageName, name }) => ({ stageName, name })),
    },
  };
}

async function ensureEngagementProject(eng) {
  requireEngagementRecoveryIntegrity();
  // New CRM round 4a (C6): every write path for a CRM row passes here first, so none runs without the row's claim
  // and an open CRM scope naming it.
  if (isCrmDeliveryRow(eng)) requireCrmDeliveryWrite(eng);
  if (eng.projectId) {
    const pending = Boolean(engagementProjectCheckpoint(eng));
    if (pending) {
      persistEngagementsOrThrow(`recovered project ${eng.projectId} for engagement ${eng.id}`);
    }
    return eng.projectId;
  }
  // C3: a CRM row brings its own partner, company, Project Manager and dates. It never reaches the by-name,
  // cross-company partner fallback below, and never gets a project without a company.
  const crmRow = isCrmDeliveryRow(eng);
  if (crmRow) {
    if (!asPositiveId(eng.clientId)) throw deliveryError("PARTNER_REQUIRED", `Delivery row ${eng.id} has no Odoo client.`);
    if (!asPositiveId(eng.companyId)) throw deliveryError("COMPANY_REQUIRED", `Delivery row ${eng.id} has no company.`);
    if (!asPositiveId(eng.managerId)) throw deliveryError("MANAGER_REQUIRED", `Delivery row ${eng.id} has no Project Manager.`);
    if (eng.type === "one_time" && !(isCalendarDate(eng.startDate) && isCalendarDate(eng.endDate) && eng.startDate <= eng.endDate)) {
      throw deliveryError("TERM_INVALID", `Delivery row ${eng.id} needs a start date on or before its end date.`);
    }
    if (eng.type !== "one_time" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(eng.termStart || ""))) {
      throw deliveryError("TERM_INVALID", `Delivery row ${eng.id} has no valid start month.`);
    }
  }
  const periods = engagementPeriods(eng);
  // Link the client partner: use the engagement's id, else find-or-create one from the client name.
  let clientPartnerId = Number(eng.clientId) || null;
  if (!clientPartnerId && eng.clientName) clientPartnerId = await ensureClientPartner(eng.clientName, eng.companyId);
  const oneTime = eng.type === "one_time";
  const projectValues = {
    name: `${eng.clientName} — ${eng.service}`,
    partner_id: clientPartnerId || false,
    user_id: Number(eng.managerId) || false,
    date_start: oneTime ? (crmRow ? eng.startDate : false) : `${eng.termStart}-01`,
    date: oneTime ? (crmRow ? eng.endDate : false) : closingDeadline(periods[periods.length - 1], 0),
    allow_milestones: !oneTime
  };
  if (Number(eng.companyId)) projectValues.company_id = Number(eng.companyId);
  // C4: the CRM marker, appended LAST, lets a retry find a project whose create committed in Odoo and failed here.
  if (crmRow && eng.projectMarker) projectValues.description = String(eng.projectMarker);
  const projectId = Number(await executeOdoo("project.project", "create", [projectValues]));
  if (!Number.isFinite(projectId) || projectId <= 0) throw new Error("Odoo did not return a valid project ID.");
  try {
    checkpointCreatedEngagementProject(eng.id, projectId);
  } catch (checkpointError) {
    // No durable local reference exists yet. Delete only the exact record created by this invocation.
    try {
      await executeOdoo("project.project", "unlink", [[projectId]]);
      engagementProjectRecovery = engagementProjectRecovery.filter((row) => !(
        Number(row.engagementId) === Number(eng.id) && Number(row.projectId) === projectId
      ));
    } catch (rollbackError) {
      throw new Error(`Project ${projectId} was created, but neither its recovery checkpoint nor exact rollback succeeded: ${checkpointError.message}; ${rollbackError.message}`);
    }
    throw checkpointError;
  }
  eng.projectId = projectId;
  // This commit precedes every milestone/task create. On failure the checkpoint remains, and boot-time
  // recovery restores this exact ID before reconciliation can touch Odoo again.
  persistEngagementsOrThrow(`new project ${projectId} for engagement ${eng.id}`);
  return projectId;
}

async function inspectOneTimeEngagementTasks(eng) {
  requireEngagementRecoveryIntegrity();
  const expected = expectedMonthlyTemplateTasks(eng.service, engagementTemplateOverride(eng));
  if (!Number(eng.projectId)) return classifyMonthlyTaskBatch(expected, []);
  const tasks = await executeOdoo("project.task", "search_read", [
    [["project_id", "=", Number(eng.projectId)]],
  ], { fields: ["id", "name", "stage_id", "project_id"], limit: 2000 });
  const actual = tasks.map((task) => ({
    id: Number(task.id),
    name: denyRecordControls(String(task.name || "")),
    stageName: denyRecordControls(odooName(task.stage_id)),
    key: monthlyTemplateTaskKey(odooName(task.stage_id), task.name),
  }));
  return classifyMonthlyTaskBatch(expected, actual);
}

async function materializeOneTimeEngagement(eng) {
  requireEngagementRecoveryIntegrity();
  await ensureEngagementProject(eng);
  const before = await inspectOneTimeEngagementTasks(eng);
  if (before.duplicates.length || before.unexpected.length) {
    throw new Error(`One-time engagement ${eng.id} has a non-canonical task batch (${before.state}).`);
  }
  if (before.missing.length) {
    await createTemplateTasks(eng.projectId, eng.service, {
      managerId: eng.managerId,
      seedDelayed: 0,
      onlyTaskKeys: before.missing.map((row) => row.key),
      ...crmTaskOptions(eng),
    });
  }
  const after = await inspectOneTimeEngagementTasks(eng);
  if (after.state !== "complete") {
    throw new Error(`One-time engagement ${eng.id} task materialization was incomplete (${after.state}).`);
  }
  eng.generatedPeriods = [];
  eng.lastRun = new Date().toISOString().slice(0, 10);
  return { projectId: Number(eng.projectId), createdTasks: before.missing.length, state: after.state };
}

async function ensureEngagementMilestone(eng, ym) {
  requireEngagementRecoveryIntegrity();
  const name = closingName(ym, eng.cadence);
  const existing = await executeOdoo("project.milestone", "search_read", [[["project_id", "=", eng.projectId], ["name", "=", name]]], { fields: ["id"], limit: 1 });
  if (existing.length) return existing[0].id;
  const seq = engagementPeriods(eng).indexOf(ym);
  return await executeOdoo("project.milestone", "create", [{
    name,
    project_id: eng.projectId,
    deadline: closingDeadline(ym, eng.closingOffsetDays),
    sequence: (seq < 0 ? 0 : seq) * 10
  }]);
}

// Reconcile the month's tasks against the exact service-template multiset. Existing unrelated tasks are
// preserved; missing template tasks are added, while duplicate template tasks/milestones are reported
// and never multiplied or deleted automatically.
async function ensureEngagementPeriodTasks(eng, ym, milestoneId, missingTaskKeys = null) {
  requireEngagementRecoveryIntegrity();
  const requested = Array.isArray(missingTaskKeys) ? missingTaskKeys : expectedMonthlyTemplateTasks(eng.service, engagementTemplateOverride(eng)).map((row) => row.key);
  if (!requested.length) return [];
  const tasks = await createTemplateTasks(eng.projectId, eng.service, {
    managerId: eng.managerId,
    deadline: closingDeadline(ym, eng.closingOffsetDays),
    deadlineStart: `${ym}-01`,
    deadlineEnd: closingDeadline(ym, 0),
    milestoneId,
    periodLabel: ymLabel(ym),
    seedDelayed: 0,
    onlyTaskKeys: requested,
    ...crmTaskOptions(eng),
  });
  return tasks;
}

async function reconcileEngagementPeriod(eng, ym, { dryRun = false } = {}) {
  requireEngagementRecoveryIntegrity();
  const before = await inspectEngagementPeriod(eng, ym);
  const recoveredProject = Boolean(engagementProjectCheckpoint(eng));
  const existingProjectDisposition = recoveredProject ? "recovered-created" : Number(eng.projectId) ? "reused" : "planned";
  const existingMilestoneDisposition = recoveredProject && before.milestoneIds.length === 1 ? "recovered-created" : before.milestoneIds.length === 1 ? "reused" : "planned";
  if (dryRun) return { dryRun: true, before, after: before, ledger: monthlyReconciliationLedger(eng, before, before, [], existingProjectDisposition, existingMilestoneDisposition, recoveredProject ? "recovered-created" : "reused") };
  if (before.milestoneIds.length > 1) return { dryRun: false, before, after: before, createdTasks: 0, ledger: monthlyReconciliationLedger(eng, before, before, [], existingProjectDisposition, "duplicate", recoveredProject ? "recovered-created" : "reused") };
  const projectExisted = Number(eng.projectId) > 0;
  await ensureEngagementProject(eng);
  const milestoneId = await ensureEngagementMilestone(eng, ym);
  const milestoneExisted = before.milestoneIds.includes(Number(milestoneId));
  const missingKeys = before.missing.map((row) => row.key);
  const createdTaskRows = await ensureEngagementPeriodTasks(eng, ym, milestoneId, missingKeys);
  const after = await inspectEngagementPeriod(eng, ym);
  return {
    dryRun: false, before, after, createdTasks: createdTaskRows.length,
    ledger: monthlyReconciliationLedger(
      eng, before, after, createdTaskRows,
      !projectExisted ? "created" : recoveredProject ? "recovered-created" : "reused",
      !milestoneExisted ? "created" : recoveredProject ? "recovered-created" : "reused",
      recoveredProject ? "recovered-created" : "reused",
    ),
  };
}

function monthlyReconciliationLedger(eng, before, after, createdTaskRows, projectDisposition, milestoneDisposition, existingTaskDisposition) {
  const createdIds = new Set(createdTaskRows.map((row) => Number(row.id)));
  const finalTasks = (after.tasks || []).map((row) => ({
    id: Number(row.id), name: row.name, stageName: row.stageName,
    disposition: createdIds.has(Number(row.id)) ? "created" : existingTaskDisposition,
  }));
  return {
    engagementId: Number(eng.id), period: after.period,
    project: {
      id: Number(eng.projectId) || before.project?.id || null,
      disposition: projectDisposition,
    },
    milestone: {
      id: after.milestone?.id || before.milestone?.id || null,
      name: after.milestone?.name || before.milestone?.name || closingName(after.period, eng.cadence),
      disposition: milestoneDisposition,
    },
    tasks: finalTasks,
    expected: (after.expected || before.expected || []).map(({ key, stageName, name }) => ({ key, stageName, name })),
    missing: (after.missing || []).map(({ key, stageName, name }) => ({ key, stageName, name })),
    duplicate: (after.duplicates || []).map(({ id, name, stageName, key }) => ({ id, name, stageName, key })),
    unexpected: (after.unexpected || []).map(({ id, name, stageName, key }) => ({ id, name, stageName, key })),
    stateBefore: before.state,
    finalState: after.state,
  };
}

// Materialize an engagement up to `uptoYm`: ensure the lasting project, ALL term milestones, and TASKS
// for periods up to uptoYm (past/current; future months stay as scheduled milestones with no tasks yet).
//
// Ticket 1800 (D3): `skipGeneratedPeriods` (default OFF) leaves a month already in eng.generatedPeriods alone:
// no Odoo read, no reconcile, and it stays generated. Only the automatic job passes it. Without it, every
// automatic run re-checked every past month against the template keyed by (stage, name), so a task a person
// later moved to another stage, renamed or deleted read as "unexpected" plus a "missing" twin, and the job
// created the twin (overdue at birth) and dropped the month from generatedPeriods for good. A month NOT in
// generatedPeriods (zero, or partial after an interrupted run) is still reconciled. The manual materialize
// route, PUT /engagements/:id and the CRM handover call without the option and reconcile every month as before.
// A skipped month is added to `done`: generatedPeriods is rewritten from `done` below, so leaving it out would
// drop it, re-reconcile it on the next run and notify its managers again.
async function materializeEngagement(eng, uptoYm = ymCurrent(), { skipGeneratedPeriods = false } = {}) {
  requireEngagementRecoveryIntegrity();
  await ensureEngagementProject(eng);
  const periods = engagementPeriods(eng);
  const alreadyGenerated = new Set(skipGeneratedPeriods && Array.isArray(eng.generatedPeriods) ? eng.generatedPeriods : []);
  const done = new Set();
  let createdTasks = 0;
  const batches = [];
  for (const ym of periods) {
    if (ym > uptoYm) { await ensureEngagementMilestone(eng, ym); continue; }
    if (alreadyGenerated.has(ym)) { done.add(ym); continue; }
    const result = await reconcileEngagementPeriod(eng, ym);
    createdTasks += result.createdTasks || 0;
    batches.push({ period: ym, state: result.after.state, expectedCount: result.after.expectedCount, existingCount: result.after.existingCount, ledger: result.ledger });
    if (result.after.state === "complete") done.add(ym);
  }
  eng.generatedPeriods = periods.filter((ym) => done.has(ym));
  eng.lastRun = new Date().toISOString().slice(0, 10);
  return { projectId: eng.projectId, periods, createdTasks, batches };
}

async function runMonthlyEngagements() {
  try {
    if (!scheduledJobTarget("monthly engagements").allowed) return;
    if (!engagementRecoveryIntegrity.available) {
      console.error(`[monthly-engagements] skipped: ${engagementRecoveryIntegrity.code} — ${engagementRecoveryIntegrity.reason}.`);
      return { skipped: true, code: engagementRecoveryIntegrity.code };
    }
    const today = ymCurrent();
    let changed = false;
    const reconciledEngagements = [];
    for (const eng of engagements) {
      if (eng.status !== "active") continue; // only active engagements materialize (pending awaits onboarding)
      if (eng.type === "one_time") continue; // one-time deals deliver via their own project — never get monthly closings
      // New CRM round 4a (C6): a CRM delivery row runs only while the handover's Odoo writes are on, under its claim
      // and inside its CRM scope; a row someone else holds is skipped this run. Every other row: as before.
      let crmClaim = null;
      if (isCrmDeliveryRow(eng)) {
        if (!CRM_HANDOVER_ODOO_WRITES || eng.retired != null) continue;
        // Round 8, as /materialize's 409 CRM_STORE_UNAVAILABLE: while the CRM store is unavailable the row's handover
        // and delivery check cannot be seen, so the row is not read, claimed or fed. The next run after the store is
        // back reconciles every due month not yet generated, so nothing is lost by skipping.
        if (crmUnavailable) {
          console.error(`[monthly-engagements] CRM delivery row #${eng.id} skipped: the CRM store is unavailable (${crmUnavailable.code}); nothing read or recorded.`);
          continue;
        }
        // Round 8, as /materialize: the row's Odoo project is read (read-only) before the claim. Gone or archived: the
        // row is skipped with no claim taken, and the check is recorded on its CRM engagement; unreadable: skipped and
        // logged, nothing recorded. The next run reads it again.
        const projectId = asPositiveId(eng.projectId);
        const project = await crmDeliveryProjectState({ odoo: crmOdoo, projectId });
        if (project.state === "missing" || project.state === "archived") {
          const code = project.state === "missing" ? "PROJECT_MISSING" : "PROJECT_ARCHIVED";
          const check = crmDeliveryCheckRecord({ code, projectId, deliveryEngagementId: eng.id, at: new Date().toISOString() });
          // Never a throw out of here: this loop's later rows, and the save of the rows already reconciled, still run.
          let recorded = false;
          try { recorded = crmRecordDeliveryCheck(CRM_ROUTE_CONTEXT, null, eng, check); }
          catch (error) { console.error(`[monthly-engagements] recording the delivery check of row #${eng.id} failed:`, error.message); }
          console.error(`[monthly-engagements] CRM delivery row #${eng.id} skipped: its Odoo project ${projectId} is ${project.state}`
            + (recorded ? "." : `; not recorded on CRM engagement #${eng.crmEngagementId} (it does not name this row, or the save failed).`));
          continue;
        }
        if (project.state !== "present") {
          console.error(`[monthly-engagements] CRM delivery row #${eng.id} skipped: its Odoo project ${projectId ?? "(none)"} could not be read (${project.detail || project.state}); nothing recorded.`);
          continue;
        }
        // Taken again after the await: the row may have been retired, ended or moved meanwhile.
        if (eng.retired != null || eng.status !== "active" || Number(eng.projectId) !== projectId) continue;
        crmClaim = claimDeliveryRow(eng.id);
        if (!crmClaim) continue;
      }
      try {
        const beforeEngagement = JSON.stringify(eng);
        const periods = engagementPeriods(eng);
        const dueMonths = periods.filter((ym) => ym <= today);
        const lastPeriodPassed = !eng.ongoing && periods.length && periods[periods.length - 1] < today;
        if (!dueMonths.length && !lastPeriodPassed) continue;
        const beforePeriods = Array.isArray(eng.generatedPeriods) ? [...eng.generatedPeriods] : [];
        const beforeSet = new Set(beforePeriods);
        // Ticket 1800 (D3): the automatic job leaves months already generated alone (see materializeEngagement).
        const materialized = crmClaim
          ? await runInCrmOdooScope(deliveryRowScope(eng), () => materializeEngagement(eng, today, { skipGeneratedPeriods: true }))
          : await materializeEngagement(eng, today, { skipGeneratedPeriods: true });
        reconciledEngagements.push(eng);
        const newlyAdded = (eng.generatedPeriods || []).filter((ym) => !beforeSet.has(ym));
        if (JSON.stringify(beforePeriods) !== JSON.stringify(eng.generatedPeriods || [])) changed = true;
        for (const batch of materialized.batches || []) {
          if (["duplicate", "unexpected"].includes(batch.state)) {
            console.error(`[monthly-engagements] engagement ${eng.id} period ${batch.period} has ${batch.state} tasks; no destructive repair was attempted.`);
          }
        }
        // Each month whose exact template set became complete needs assignment — notify managers once.
        for (const ym of newlyAdded) {
          pushNotification({ type: "engagement_period", audience: "managers", message: `🗓️ ${ymLabel(ym)} tasks are ready for ${eng.clientName} — ${eng.service}. Assign your team to start the month.` });
        }
        // Term-end: once the last period has passed and every period is generated, complete + flag for renewal.
        if (lastPeriodPassed && (eng.generatedPeriods || []).length >= periods.length && eng.status === "active") {
          eng.status = "completed"; eng.renewalDue = true; changed = true;
          pushNotification({ type: "engagement_renewal", audience: "managers", message: `🔁 Engagement ended: ${eng.service} for ${eng.clientName} — ready to renew.` });
        }
        if (beforeEngagement !== JSON.stringify(eng)) changed = true;
      } catch (e) { console.error(`Monthly engagement #${eng.id} materialize failed:`, e.message); }
      finally { if (crmClaim) releaseDeliveryRow(eng.id, crmClaim); }
    }
    if (changed) persistEngagementsOrThrow("monthly engagement reconciliation");
    reconciledEngagements.forEach(finalizeEngagementProjectCheckpoint);
  } catch (error) { console.error("Monthly engagements run failed:", error.message); }
}

// Scan open monthly closings (milestones not yet reached): push a daily digest of overdue + due-soon
// closings to managers via the notification bell. Returns counts (also used by a manual trigger route).
async function scanClosings(notify = true) {
  if (!scheduledJobTarget("closing scan").allowed) return { overdue: 0, dueSoon: 0, overdueProjects: [] };
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  let list = [];
  try { list = await searchReadOdoo("project.milestone", [["is_reached", "=", false], ["name", "ilike", "Monthly Closing"]], ["id", "name", "deadline", "project_id"], { limit: 500 }); }
  catch (e) { console.error("scanClosings read failed:", e.message); return { overdue: 0, dueSoon: 0, overdueProjects: [] }; }
  // Clean start (28 Sep): skip closings of ARCHIVED projects. project.milestone has no `active` field, so
  // Odoo's active_test never hides a milestone whose project was archived; without this, the daily scan
  // keeps raising overdue closings (and re-filling a cleared tray) for projects that were archived by the
  // reset. `read` returns records regardless of active state, so archived projects come back here and are
  // dropped. A closing with no project (the defensive branch below) is kept, as before.
  const projIds = [...new Set(list.map((m) => asPositiveId(Array.isArray(m.project_id) ? m.project_id[0] : m.project_id)).filter(Boolean))];
  if (projIds.length) {
    let archived = new Set();
    try {
      const rows = await executeOdoo("project.project", "read", [projIds], { fields: ["active"] });
      archived = new Set(rows.filter((p) => p && p.active === false).map((p) => p.id));
    } catch (e) {
      // Fail CLOSED: if we cannot tell which projects are archived, do not notify at all rather than raise
      // closings for archived clients. A read failure here already logs; the scan returns nothing this tick.
      console.error("scanClosings project-active read failed:", e.message);
      return { overdue: 0, dueSoon: 0, overdueProjects: [] };
    }
    if (archived.size) list = list.filter((m) => !archived.has(asPositiveId(Array.isArray(m.project_id) ? m.project_id[0] : m.project_id)));
  }
  const onDate = (m) => String(m.deadline || "").slice(0, 10);
  const overdue = list.filter((m) => m.deadline && onDate(m) < today);
  const dueSoon = list.filter((m) => m.deadline && onDate(m) >= today && onDate(m) <= soon);
  const projOf = (m) => odooName(m.project_id);
  if (notify) {
    // Role split: one row per PROJECT, carrying that project, addressed to the Administrator and to the
    // Project Manager who signs the closing off (closingNoticeManagerId). A closing with no project, or no
    // Project Manager who could sign it off, reaches the Administrator only. One row per project per day.
    const companyOf = await projectCompanies([...overdue, ...dueSoon].map((m) => asPositiveId(Array.isArray(m.project_id) ? m.project_id[0] : m.project_id)));
    for (const [type, rows] of [["closing_overdue", overdue], ["closing_due", dueSoon]]) {
      const byProject = new Map();
      for (const m of rows) {
        const pid = asPositiveId(Array.isArray(m.project_id) ? m.project_id[0] : m.project_id);
        if (!byProject.has(pid)) byProject.set(pid, []);
        byProject.get(pid).push(m);
      }
      for (const [pid, list] of byProject) {
        const name = pid ? notifName(projOf(list[0]), 2 * NOTIFICATION_NAME_MAX) : `${list.length} closing${list.length === 1 ? "" : "s"} without a project`;
        const count = list.length > 1 ? ` (${list.length} months)` : "";
        // Ticket 1866: the Project Manager is per month; one row covers the project's listed months, so it goes to
        // that Project Manager only when every listed month has the same one, else to the Administrator only.
        const managers = pid ? [...new Set(list.map((m) => closingNoticeManagerId(pid, companyOf.get(pid), closingPeriodOfMilestone(m.name))))] : [];
        const managerId = managers.length === 1 ? managers[0] : null;
        pushNotification({
          type, audience: "closing", projectId: pid, closingManagerAccountId: managerId,
          // One row per project, kind, day AND recipient set: a re-scan after a failed Odoo read still reaches
          // the Project Manager the same day, instead of being swallowed by the earlier Administrator-only row.
          dedupeKey: `${type}:${pid || "none"}:${today}:${managerId || "admin-only"}`,
          message: type === "closing_overdue" ? `⚠️ Monthly closing overdue: ${name}${count}.` : `🔔 Monthly closing due within 3 days: ${name}${count}.`,
        });
      }
    }
  }
  return { overdue: overdue.length, dueSoon: dueSoon.length, overdueProjects: [...new Set(overdue.map(projOf))] };
}

function publicEngagement(eng, callerCompanyId = null) {
  const periods = engagementPeriods(eng);
  const workflow = crmWorkflowForLead(eng.leadId);
  // Ticket 1866: the Project Manager who may sign each month's closing (the sign-off route's own lookup).
  const closingCompany = asPositiveId(eng.companyId) ?? asPositiveId(callerCompanyId);
  const closingManagerByPeriod = eng.projectId && closingCompany
    ? Object.fromEntries(periods.map((ym) => [ym, closingPmAccountId(eng.projectId, ym, closingCompany)])) : {};
  return { ...eng, periods, termEnd: periods[periods.length - 1], closingManagerByPeriod,
    // C5: a CRM delivery row carries its own Project Manager; every other row keeps the old CRM's workflow lookup.
    projectManagerAccountId: isCrmDeliveryRow(eng) ? asPositiveId(eng.projectManagerAccountId) : (Number(workflow?.projectManagerAccountId) || null),
    clientHandlerAccountId: Number(workflow?.clientHandlerAccountId) || null,
    lifecycle: workflow?.lifecycle || null, lifecycleStatus: workflow?.lifecycleStatus || null };
}

// Wave 2 Leak 2: was `(_req, res)` and returned EVERY client's engagements (commercial
// relationships: client + service + status). Scoped by caller — engagement records carry
// clientName, so a client gets only their own; no clientName ⇒ empty (fail closed). Staff: all.
app.get("/integrations/odoo/engagements", async (req, res) => {
  const all = engagements.map((eng) => publicEngagement(eng, req.account?.companyId));
  if (req.account?.roleKey === "client") {
    // T1.6-a: monthly closings ride with the `progress` category. Withheld as an empty, same-shaped
    // payload with a distinct `scoped` value, so the browser can tell "not granted" from "none yet".
    if (!portalCategoriesFor(req.account).includes("progress")) {
      return res.json({ source: "server", engagements: [], scoped: "client-category-withheld" });
    }
    const me = callerClientRef(req.account);
    // Prefer id: engagement records carry a clientId slot. Where it is still null (all of them in
    // this store today), fall back to the company name resolved FROM the caller's clientId.
    // Full normaliser (containmentKey) on BOTH sides — the same authority the staff path uses at :7925.
    // This was the partial trim/lower, so a client could be refused their OWN engagement (C-1) that a
    // staff member, keyed through containmentKey, could see on the same row.
    const want = containmentKey(await callerMatchName(me));
    const scoped = !me.id ? [] : all.filter((e) => {
      const eid = Number(e.clientId);
      if (me.id && Number.isFinite(eid) && eid > 0) return eid === me.id;
      return want ? containmentKey(e.clientName) === want : false;
    });
    return res.json({ source: "server", engagements: scoped.map(clientEngagementRow), scoped: "client" });
  }
  // SCOPE DECISION (stated, not defaulted): a scoped role sees the engagements of THEIR clients, on the
  // same basis as their projects. Firm-wide would turn the Closings tracker into the client-list oracle
  // the project scoping just closed. Keyed on projectId first (the strongest link), then clientId, then
  // — only because clientId is null on every record in this store — an exact clientName match.
  const mine = await visibleClients(req);
  if (mine === "ALL") { res.json({ source: "server", engagements: all }); return; }
  const scope = await requestScope(req);
  const visible = all.filter((e) => {
    if (scopeAllows(scope, e.projectId)) return true;
    const cid = Number(e.clientId);
    if (Number.isFinite(cid) && cid > 0) return mine.ids.has(cid);
    const nm = containmentKey(e.clientName); // one normaliser on both sides (AUD-R6-F-12)
    return nm ? mine.names.has(nm) : false; // no client association ⇒ withheld (fail closed)
  });
  res.json({ source: "server", engagements: visible, scoped: "staff-visibility" });
});

app.put("/integrations/odoo/engagements/:id", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  // Engagement CRUD is a delivery-management action; it had NO authorization at all.
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to manage engagements." });
    return;
  }
  const eng = engagements.find((e) => e.id === Number(req.params.id));
  // D3: the visibility test runs BEFORE any mutation and answers identically to "no such id". Doing it
  // after the write was the whole chain: the write fired appendAudit(`… — ${clientName}`), and
  // GET /audit-log own-events read that name straight back to the caller. Refusing here means no
  // mutation, no audit entry, no echo — the chain has no first link left. This does narrow who may
  // WRITE (you cannot write an engagement you cannot see); that is a visibility-derived restriction,
  // not the Stage 2 capability model, and it is the only way to stop the entry being created at all.
  if (!eng || !(await callerMaySeeEngagement(req, eng))) { engagementNotFound(res); return; }
  // STAGE 2 — the authority layer Stage 1.1 deferred. Visibility answers "does this exist for you";
  // this answers "may you change it". Deliberately a 403 and NOT engagementNotFound(): the caller has
  // already passed the visibility gate above, so the engagement's existence is not a secret from them
  // and there is no oracle to protect. Collapsing the two would tell an authorized reader their own
  // client vanished.
  if (!(await callerMayEditEngagement(req, eng))) { res.status(403).json({ error: AUTHORITY_ERROR }); return; }
  // New CRM round 4a (C6, Q63): a CRM delivery row is changed only from the CRM, before anything here mutates it.
  if (isCrmDeliveryRow(eng)) { crmDeliveryRowRefusal(res, 409, "CRM_DELIVERY_ROW"); return; }
  const intendedStatus = ["active", "paused", "completed"].includes(req.body?.status) ? req.body.status : eng.status;
  const intendedTermStart = /^\d{4}-\d{2}/.test(String(req.body?.termStart || "")) ? String(req.body.termStart).slice(0, 7) : eng.termStart;
  if (intendedStatus === "active" && intendedTermStart && !engagementRecoveryIntegrity.available) {
    sendEngagementRecoveryUnavailable(res);
    return;
  }
  if (["active", "paused", "completed"].includes(req.body?.status)) eng.status = req.body.status;
  if (["retainer", "one_time"].includes(req.body?.type)) eng.type = req.body.type;
  if (["monthly", "quarterly", "yearly"].includes(req.body?.cadence)) eng.cadence = req.body.cadence;
  if (typeof req.body?.ongoing === "boolean") eng.ongoing = req.body.ongoing;
  if (typeof req.body?.durationConfirmed === "boolean") eng.durationConfirmed = req.body.durationConfirmed;
  if (/^\d{4}-\d{2}/.test(String(req.body?.termStart || ""))) eng.termStart = String(req.body.termStart).slice(0, 7);
  if (Number.isFinite(Number(req.body?.durationMonths))) eng.durationMonths = Math.max(1, Math.min(120, Number(req.body.durationMonths)));
  if (Number.isFinite(Number(req.body?.closingOffsetDays))) eng.closingOffsetDays = Math.max(0, Number(req.body.closingOffsetDays));
  // managerId becomes project.project.user_id (ensureEngagementProject) — the SAME field the
  // approve-completion separation-of-duties check reads as `ownerId` to exempt the project owner
  // from the "you can't approve your own work" rule. Gating PATCH /projects/:id/owner alone left
  // this second writer open, so changing it here demands the same capability that endpoint and
  // /tasks/:id/assign demand. That separation is not theoretical: hr_head holds createEngagement
  // AND approveTaskCompletion but NOT assignEmployees — precisely the combination that could
  // otherwise mint itself an owner exemption and then sign off its own work.
  // A no-op re-send of the current managerId is allowed through, so an ordinary engagement edit by
  // a createEngagement holder doesn't 403 on a field it never changed.
  const nextManagerId = Number(req.body?.managerId);
  if (nextManagerId && nextManagerId !== Number(eng.managerId)) {
    if (!accountCan(req.account, "assignEmployees")) {
      res.status(403).json({ error: "You do not have permission to change an engagement's manager." });
      return;
    }
    eng.managerId = nextManagerId;
  }
  let materialized = null;
  if (eng.status === "active" && eng.termStart) { try { materialized = await materializeEngagement(eng); } catch (e) { console.error("Engagement re-materialize failed:", e.message); } }
  if (saveEngagements() && materialized) finalizeEngagementProjectCheckpoint(eng);
  appendAudit(req, "recurring", `updated engagement "${eng.service} — ${eng.clientName}"`);
  // STAGE 1.1: scope the ECHO, not the authority. This response returns the whole engagement —
  // clientName, clientId, service, status — so walking :id enumerated the firm's entire engagement
  // book, with 404-vs-200 as a clean existence oracle. staffScopeDeny could not see it because Stage 1
  // is GET-only, which is exactly how a READ leak hides inside a write route.
  // Who may WRITE is untouched (still the createEngagement capability) — that is Stage 2's boundary
  // and widening it here would blur the stages. All that changes is what the reply discloses.
  res.json(await scopedEngagementEcho(req, eng, materialized));
});

app.delete("/integrations/odoo/engagements/:id", async (req, res) => {
  // Sibling of the PUT/materialize gates added alongside it — an ungated delete would let any staff
  // account destroy a client's engagement record, and leaving one of three writers open is the
  // pattern that has now blocked this work twice.
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to manage engagements." });
    return;
  }
  const removed = engagements.find((e) => e.id === Number(req.params.id));
  // Third writer, same D3 gate. Its audit line also names the client, so deleting a foreign engagement
  // would have seeded a readable own-event exactly like PUT did — and destroyed the record besides.
  //
  // Note the shape carefully: DELETE answers a MISSING id with an idempotent 200 {ok:true}, so gating
  // only the foreign case would have re-created the oracle inverted — 200 for "no such engagement" vs
  // 404 for "exists, not yours". For a scoped caller both now answer 404 identically. Firm-wide callers
  // keep the idempotent 200, since there is nothing to hide from them and the UI relies on it.
  if (!isFirmWideRole(req.account) && (!removed || !(await callerMaySeeEngagement(req, removed)))) {
    engagementNotFound(res);
    return;
  }
  // STAGE 2 — authority on top, but ONLY once the caller has passed the visibility gate above, so the
  // 404-vs-200 shape Stage 1.1 built is preserved exactly: a caller who cannot SEE the engagement still
  // gets the indistinguishable 404 and never reaches this line. Note this reads `removed`, which for a
  // firm-wide caller may be undefined on a missing id — isStage2FirmWide short-circuits before that
  // matters, and the idempotent 200 below is unchanged for them.
  if (removed && !(await callerMayEditEngagement(req, removed))) {
    res.status(403).json({ error: AUTHORITY_ERROR });
    return;
  }
  // New CRM round 4a (C6, Q63): a CRM delivery row is never deleted here; its handover and project depend on it.
  if (removed && isCrmDeliveryRow(removed)) { crmDeliveryRowRefusal(res, 409, "CRM_DELIVERY_ROW"); return; }
  engagements = engagements.filter((e) => e.id !== Number(req.params.id));
  saveEngagements();
  if (removed) appendAudit(req, "recurring", `removed engagement "${removed.service} — ${removed.clientName}" (Odoo project kept)`);
  res.json({ source: "server", ok: true });
});

app.post("/integrations/odoo/engagements/:id/materialize", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  // Creates the engagement's Odoo project (owner = the stored managerId) and its tasks. Ungated, it
  // let any authenticated staff account drive project/task creation; the owner it stamps is the one
  // guarded above, so both writers of that field are now behind a capability.
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to manage engagements." });
    return;
  }
  const eng = engagements.find((e) => e.id === Number(req.params.id));
  // Same D3 gate as PUT — this sibling also audits `… — ${clientName}` on success.
  if (!eng || !(await callerMaySeeEngagement(req, eng))) { engagementNotFound(res); return; }
  // STAGE 2 — the authority layer Stage 1.1 deferred. Visibility answers "does this exist for you";
  // this answers "may you change it". Deliberately a 403 and NOT engagementNotFound(): the caller has
  // already passed the visibility gate above, so the engagement's existence is not a secret from them
  // and there is no oracle to protect. Collapsing the two would tell an authorized reader their own
  // client vanished.
  if (!(await callerMayEditEngagement(req, eng))) { res.status(403).json({ error: AUTHORITY_ERROR }); return; }
  if (!engagementRecoveryIntegrity.available) {
    sendEngagementRecoveryUnavailable(res);
    return;
  }
  // New CRM round 4a (C6, Q61/Q85). A CRM delivery row may be materialized here only once its handover has given it
  // a project and made it active, only while the handover's Odoo writes are on, and only under its claim, inside a
  // CRM scope that allows tasks and milestones for that project and nothing else. With AUTO_MONTHLY off this is how
  // a CRM retainer gets month 2 onward. Every other row: exactly as before.
  let crmClaim = null;
  if (isCrmDeliveryRow(eng)) {
    if (!CRM_HANDOVER_ODOO_WRITES) { crmDeliveryRowRefusal(res, 409, "CRM_ODOO_WRITES_OFF"); return; }
    // Round 8: a stale project is recorded in the CRM store, so it must be usable; a retired row is never fed again.
    if (crmUnavailable) { crmDeliveryRowRefusal(res, 409, "CRM_STORE_UNAVAILABLE"); return; }
    if (eng.retired != null) { crmDeliveryRowRefusal(res, 409, "ROW_ALREADY_RETIRED"); return; }
    if (eng.status !== "active" || !asPositiveId(eng.projectId)) { crmDeliveryRowRefusal(res, 409, "CRM_DELIVERY_ROW"); return; }
    // Round 8: the row's project is read (read-only) before the claim. Gone or archived: that is recorded on the CRM
    // engagement (handover.deliveryCheck) and nothing else is written; unreadable: nothing is written at all.
    const projectId = Number(eng.projectId);
    const project = await crmDeliveryProjectState({ odoo: crmOdoo, projectId });
    if (project.state === "missing" || project.state === "archived") {
      const code = project.state === "missing" ? "PROJECT_MISSING" : "PROJECT_ARCHIVED";
      // Review fixes: recorded only on the CRM engagement that names this row as its delivery (same company), and a
      // check with the same code, project and row as the one stored is not saved or audited again; the 409 is the same.
      const check = crmDeliveryCheckRecord({ code, projectId, deliveryEngagementId: eng.id, at: new Date().toISOString() });
      if (!crmRecordDeliveryCheck(CRM_ROUTE_CONTEXT, req, eng, check)) {
        console.error(`[crm] delivery row #${eng.id}'s Odoo project ${projectId} is ${project.state}; not recorded on CRM engagement #${eng.crmEngagementId} (it does not name this row, or the save failed)`);
      }
      crmDeliveryRowRefusal(res, 409, `DELIVERY_${code}`);
      return;
    }
    if (project.state !== "present") { crmDeliveryRowRefusal(res, 409, "ODOO_UNAVAILABLE", { error: CRM_ERRORS.PROJECT_UNREADABLE }); return; }
    // Taken again after the await: the row may have been retired meanwhile.
    if (eng.retired != null) { crmDeliveryRowRefusal(res, 409, "ROW_ALREADY_RETIRED"); return; }
    if (eng.status !== "active" || Number(eng.projectId) !== projectId) { crmDeliveryRowRefusal(res, 409, "CRM_DELIVERY_ROW"); return; }
    crmClaim = claimDeliveryRow(eng.id);
    if (!crmClaim) { crmDeliveryRowRefusal(res, 409, "DELIVERY_ROW_BUSY"); return; }
  }
  try {
    const requestedPeriod = req.body?.period === undefined ? "" : String(req.body.period);
    if (requestedPeriod) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedPeriod) || !engagementPeriods(eng).includes(requestedPeriod)) {
        res.status(400).json({ error: "The requested period is not part of this engagement." });
        return;
      }
      const dryRun = req.body?.dryRun !== false;
      const metadataBefore = {
        generatedPeriods: [...(Array.isArray(eng.generatedPeriods) ? eng.generatedPeriods : [])],
        lastRun: eng.lastRun || null,
      };
      const reconciliation = crmClaim
        ? await runInCrmOdooScope(deliveryRowScope(eng), () => reconcileEngagementPeriod(eng, requestedPeriod, { dryRun }))
        : await reconcileEngagementPeriod(eng, requestedPeriod, { dryRun });
      if (!dryRun) {
        const generated = new Set(Array.isArray(eng.generatedPeriods) ? eng.generatedPeriods : []);
        if (reconciliation.after.state === "complete") generated.add(requestedPeriod); else generated.delete(requestedPeriod);
        eng.generatedPeriods = engagementPeriods(eng).filter((period) => generated.has(period));
        eng.lastRun = new Date().toISOString().slice(0, 10);
        persistEngagementsOrThrow(`period ${requestedPeriod} reconciliation for engagement ${eng.id}`);
        appendAudit(req, "recurring", `reconciled ${requestedPeriod} engagement tasks for "${eng.service} — ${eng.clientName}"`, {
          stateBefore: reconciliation.before.state,
          stateAfter: reconciliation.after.state,
          createdTasks: reconciliation.createdTasks || 0,
        });
        finalizeEngagementProjectCheckpoint(eng);
      }
      reconciliation.ledger.metadata = {
        before: metadataBefore,
        after: {
          generatedPeriods: [...(Array.isArray(eng.generatedPeriods) ? eng.generatedPeriods : [])],
          lastRun: eng.lastRun || null,
        },
      };
      // C6: on a CRM row an incomplete batch is reported, not answered as success; the progress is saved above.
      if (crmClaim && !dryRun && reconciliation.after.state !== "complete") {
        crmDeliveryRowRefusal(res, 502, "TASKS_INCOMPLETE", { batches: [{ period: requestedPeriod, state: reconciliation.after.state }] });
        return;
      }
      res.json({ source: "Odoo", engagementId: eng.id, projectId: eng.projectId || null, ...reconciliation });
      return;
    }
    const materialized = crmClaim
      ? await runInCrmOdooScope(deliveryRowScope(eng), () => materializeEngagement(eng))
      : await materializeEngagement(eng);
    persistEngagementsOrThrow(`materialization for engagement ${eng.id}`);
    finalizeEngagementProjectCheckpoint(eng);
    appendAudit(req, "recurring", `materialized engagement "${eng.service} — ${eng.clientName}"`);
    if (crmClaim && (materialized.batches || []).some((batch) => batch.state !== "complete")) {
      crmDeliveryRowRefusal(res, 502, "TASKS_INCOMPLETE", { batches: materialized.batches.map((batch) => ({ period: batch.period, state: batch.state })) });
      return;
    }
    // Same echo scoping as PUT above — a sibling route with the identical disclosure.
    res.json({ ok: true, ...(await scopedEngagementEcho(req, eng, materialized)) });
  } catch (error) {
    console.error("Materialize engagement failed:", error.message);
    if (String(error.code || "").startsWith("ENGAGEMENT_RECOVERY_")) { sendEngagementRecoveryUnavailable(res, error); return; }
    res.status(502).json({ error: "Unable to materialize the engagement." });
  } finally {
    if (crmClaim) releaseDeliveryRow(eng.id, crmClaim);
  }
});

// Close / reopen a monthly milestone (= that month's "closing"). is_reached drives the tracker cell;
// reached_date is computed by Odoo from is_reached, so we write only the flag.
app.post("/integrations/odoo/milestones/:id/close", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  // Milestone siblings of the engagement writers: same delivery domain, same capability. All three
  // (close, reopen, closings/scan) are gated together — gating one of N is the pattern that has now
  // blocked this work three times.
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to manage delivery milestones." });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: "A valid milestone id is required." }); return; }
  // STAGE 2 — scoped to the milestone's project. Found by the sweep, not on the brief's list.
  if (await rejectUnlessMayEditMilestone(req, res, id)) return;
  try {
    // A RECORD OF A STATE CHANGE IS COMPOSED FROM A READ TAKEN BEFORE THE WRITE (AUD-R6-F-10).
    // This read AFTER writing, so the only value it could ever report was the one the caller supplied,
    // and the ledger line was `closed monthly milestone "X"` with `facts: null` — a route recording its
    // own input is not recording a change. Re-closing an already-reached milestone therefore could not
    // name the reached_date it stood on. This is the second of the exactly two members of the class
    // AUD-R5-B-5's fix clause put inside the boundary; the reopen sibling was closed last round and
    // this one was neither closed nor disclosed.
    let priorMilestone = null;
    try {
      const [m] = await executeOdoo("project.milestone", "read", [[id]], { fields: ["name", "is_reached", "reached_date"] });
      priorMilestone = m || null;
    } catch (err) {
      // Not fatal to the close, but the ledger must say the prior state is unknown rather than imply
      // there was nothing there — an absent fact and a null fact are different facts.
      console.error(`[milestones] could not read milestone ${id} before closing it: ${err.message}`);
    }
    await executeOdoo("project.milestone", "write", [[id], { is_reached: true }]);
    const [ms] = await executeOdoo("project.milestone", "read", [[id]], { fields: ["name", "is_reached", "reached_date", "project_id"] });
    appendAudit(
      req,
      "recurring",
      `closed monthly milestone "${priorMilestone?.name || ms?.name || `#${id}`}"`,
      {
        closedMilestone: priorMilestone
          ? { id, wasReached: priorMilestone.is_reached === true, reachedDate: priorMilestone.reached_date || null }
          : { id, priorStateUnknown: true },
      },
    );
    const closedProjectId = asPositiveId(Array.isArray(ms?.project_id) ? ms.project_id[0] : ms?.project_id);
    const closedCompany = closedProjectId ? (await projectCompanies([closedProjectId])).get(closedProjectId) : null;
    pushNotification({ type: "milestone_closed", audience: "closing", projectId: closedProjectId, closingManagerAccountId: closedProjectId ? closingNoticeManagerId(closedProjectId, closedCompany, closingPeriodOfMilestone(ms?.name)) : null, message: `✅ Month closed: ${notifName(ms?.name || `milestone #${id}`)}` });
    res.json({ source: "Odoo", ok: true, id, isReached: Boolean(ms?.is_reached), reachedDate: ms?.reached_date || null });
  } catch (error) {
    console.error("Close milestone failed:", error.message);
    res.status(502).json({ error: "Unable to close this milestone." });
  }
});
app.post("/integrations/odoo/milestones/:id/reopen", async (req, res) => {
  if (rejectNonTestServerWrite(res)) return;
  if (rejectReadOnlyOdooWrite(res)) return;
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to manage delivery milestones." });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: "A valid milestone id is required." }); return; }
  // STAGE 2 — scoped to the milestone's project. Found by the sweep, not on the brief's list.
  if (await rejectUnlessMayEditMilestone(req, res, id)) return;
  try {
    // AUD-R5-B-5, the sibling member. This wrote is_reached:false and recorded only that a reopen
    // happened — the reached_date it destroyed went with it, unreconstructable, exactly the shape the
    // taskApprovals case was blocked for. Read first, so the record can name what the write removed.
    let priorMilestone = null;
    try {
      const [m] = await executeOdoo("project.milestone", "read", [[id]], { fields: ["name", "is_reached", "reached_date"] });
      priorMilestone = m || null;
    } catch (err) {
      // Not fatal to the reopen, but the ledger must say the prior state is unknown rather than imply
      // there was nothing to destroy — an absent fact and a null fact are different facts.
      console.error(`[milestones] could not read milestone ${id} before reopening it: ${err.message}`);
    }
    await executeOdoo("project.milestone", "write", [[id], { is_reached: false }]);
    appendAudit(
      req,
      "recurring",
      `reopened monthly milestone "${priorMilestone?.name || `#${id}`}"`,
      {
        clearedMilestone: priorMilestone
          ? { id, wasReached: priorMilestone.is_reached === true, reachedDate: priorMilestone.reached_date || null }
          : { id, priorStateUnknown: true },
      },
    );
    res.json({ source: "Odoo", ok: true, id, isReached: false });
  } catch (error) {
    console.error("Reopen milestone failed:", error.message);
    res.status(502).json({ error: "Unable to reopen this milestone." });
  }
});

// Manual trigger for the closings reminder/overdue scan (the daily 9 AM tick runs it automatically).
// `_req` was unused because nothing here consulted the caller — which was precisely the gap.
app.post("/integrations/odoo/closings/scan", async (req, res) => {
  if (!accountCan(req.account, "createEngagement")) {
    res.status(403).json({ error: "You do not have permission to run a closings scan." });
    return;
  }
  try {
    const r = await scanClosings(true);
    res.json({ source: "server", ...r, unread: notifications.filter((n) => !n.read).length });
  } catch (error) {
    console.error("Closings scan failed:", error.message);
    res.status(502).json({ error: "Closing scan failed." });
  }
});

// ═══ UID 1450 — DENY-BY-DEFAULT AT THE ROUTER, IN REPORT-ONLY MODE ═══════════════════════════════
//
// THE PROPERTY: a mutating route with no declared authority is refused, not passed. The answer lives
// with the route, so forgetting produces a refusal rather than an opening. This block is the REPORT
// half — it logs what WOULD have been refused and changes nothing. Enforcement is selected explicitly
// with ROUTE_AUTHORITY_MODE after the declaration census is clean.
//
// WHY IT KEYS ON THE ROUTER. `app.router.stack` is the one enumerable list of what this process will
// actually serve, and `layer.match()` is the router's own compiled matcher. R-30 Phase 1 measured why
// nothing else will do: many mutating routes reach their capability somewhere other than their own
// handler text, 11 through an outer matcher table and one EXCLUSIVELY so. A map from guards to routes
// maintained by a human reading code is the method that produced the wrong count in the first place.
//
// ONE DECLARATION, ONE EFFECT BOUNDARY. Each entry below is an authentic policy object made by the
// private registry. At boot that exact object constructs the first live route wrapper; the same captured
// capability or ownership decision both authorizes the request and supplies immutable census metadata.
// No handler-source inference or independently authored guard description participates.
//
// FOUR OUTCOMES, NOT TWO. A two-state report ("refused / passed") cannot see the difference between a
// capability denial and an environment kill-switch, because both answer 403 — UID 1606b gives the latter
// a `code` so they are distinguishable at all. Nor can it see the difference between a route with no
// CAPABILITY and a route with no AUTHORITY: `PATCH /tasks/:id/recurrence` is guarded by project
// ownership and by no capability whatsoever, so a naive "no declared capability → refuse" gate would
// close a legitimate path. That is where the eighth instance on this project would come from.
const ROUTE_AUTHORITY_MODE = String(process.env.ROUTE_AUTHORITY_MODE || "report").toLowerCase();
const ROUTE_AUTHORITY_CLASSES = routeAuthorityRegistry.AUTHORITY_CLASSES;
const capabilityAuthority = (...args) => routeAuthorityRegistry.policy.capability(...args);
const ownershipAuthority = (...args) => routeAuthorityRegistry.policy.ownership(...args);
const publicAuthority = () => routeAuthorityRegistry.policy.public();
const unbuiltAuthority = () => routeAuthorityRegistry.policy.unbuilt();

const ownershipAllowed = () => true;
const authorityParam = (req, name) => req.params?.[name] ?? req.__routeAuthorityParams?.[name];
function personalTaskOwner(req) {
  return personalTasks.some((task) => Number(task.id) === Number(authorityParam(req, "id"))
    && Number(task.ownerAccountId) === workspaceAccountId(req))
    ? true : { status: 404, error: "Personal task not found." };
}
function notificationTrayOwner(req) {
  const requested = Array.isArray(req.body?.ids) ? new Set(req.body.ids) : null;
  req.__routeAuthorityNotificationIds = new Set(notifications
    .filter((notification) => (!requested || requested.has(notification.id)) && notificationAddressedTo(notification, req.account))
    .map((notification) => notification.id));
  return true;
}
function supportTicketParticipant(req) {
  return supportTickets.some((ticket) => ticket.ticketId === authorityParam(req, "ticketId") && ticketFor(ticket, req))
    ? true : { status: 404, error: "Support ticket not found." };
}
function supportTicketRecipient(req) {
  const ticket = supportTickets.find((item) => item.ticketId === authorityParam(req, "ticketId") && ticketFor(item, req));
  if (!ticket) return { status: 404, error: "Support ticket not found." };
  return Number(ticket.recipientAccountId) === workspaceAccountId(req)
    ? true : { status: 403, error: "You are not allowed to make that status change." };
}
function cleanupAdministrator(req) {
  return req.account?.roleKey === "admin"
    ? true : { status: 403, error: "Administrator authorization is required for controlled test cleanup." };
}
async function recurrenceTaskOwner(req, res) {
  const taskId = Number(authorityParam(req, "id"));
  if (!Number.isFinite(taskId)) return true; // the handler owns the public input-validation response
  if (rejectNonTestServerWrite(res) || rejectReadOnlyOdooWrite(res)) return { handled: true };
  req.__routeAuthorityRecurrenceEnvironmentChecked = true;
  if (await rejectUnlessMayEditTask(req, res, taskId)) return { handled: true };
  req.__routeAuthorityRecurrenceTaskId = taskId;
  return true;
}
// ══ NEW CRM — ROUND 1a: THE STORE, THE GATE, THE CLIENT ROUTES ═══════════════════════════════════
//
// Contract: docs/branches/t1-new-crm-r1a.md section 1, written before this code. The CRM keeps its own
// records on this server; round 1a writes NOTHING to Odoo (partner reads only, for search-before-create).
//
// PLACEMENT: after every helper it uses (backupStoreFile, localMutationWithAudit, pushNotification,
// accountCan, the audit ledger) has been initialised, and before the ROUTE_AUTHORITY census below, which
// wraps the two declared write routes. The gate middleware is registered before the routes it guards.
// THE TWO WAYS CRM CODE REACHES ODOO (round 4b). crmOdoo reads only: a method crmOdooMethodAllowed does not list
// is refused here, before any network call, and the refusal is logged. The existing write rejector is a per-route
// opt-in and the record sanitiser cleans values, not methods, so without this the claim "the CRM reads from Odoo"
// was true of the code as written and enforced by nothing. docs/crm-odoo-read-only.mjs grades it: a planted CRM
// write is refused, and the same write with this check removed reaches the mock. crmOdooWrite, below it, is the
// handover's only write path: refused while CRM_HANDOVER_ODOO_WRITES is off and outside a CRM scope, and inside
// one every call is checked by the scope decision in the shared Odoo call (plan §2.4). No other CRM code calls Odoo.
async function crmOdoo(model, method, args = [], kwargs = {}) {
  if (!crmOdooMethodAllowed(method)) {
    console.error(`[crm] refused an Odoo ${String(model)}.${String(method)} call: the CRM only reads from Odoo`);
    const error = new Error(`The CRM only reads from Odoo; ${String(model)}.${String(method)} was refused.`);
    error.code = "CRM_ODOO_WRITE_REFUSED";
    throw error;
  }
  return executeOdoo(model, method, args, kwargs);
}
async function crmOdooWrite(model, method, args = [], kwargs = {}) {
  if (!CRM_HANDOVER_ODOO_WRITES) throw deliveryError("CRM_ODOO_WRITES_OFF", "Odoo writes from the CRM handover are switched off.");
  if (!crmOdooScope.getStore()) throw deliveryError("CRM_ODOO_NO_SCOPE", "A CRM handover Odoo write needs an open handover scope.");
  return executeOdoo(model, method, args, kwargs);
}
const CRM_RECORDS_PATH = path.join(DATA_DIR, "crm-records.json");
const CRM_SEQUENCE_PATH = path.join(DATA_DIR, "crm-sequence.json");
const CRM_COMPANY_PAIR = configuredCompanyPair(process.env);
let crmRecords = [];
let crmHighWater = 0;
let crmUnavailable = null; // { code, error, reason } while the CRM is switched off
(function loadCrmStore() {
  let records = [];
  if (fs.existsSync(CRM_RECORDS_PATH)) {
    let parsed = null; let bad = null;
    try { parsed = JSON.parse(fs.readFileSync(CRM_RECORDS_PATH, "utf8")); } catch { bad = "the file is not valid JSON"; }
    if (!bad) { const check = validateCrmRecords(parsed); if (check.ok) records = parsed; else bad = check.reason; }
    if (bad) {
      // Q35: back up, switch the CRM off with a clear message, keep the rest of the dashboard running.
      // The file itself is never written while the CRM is off, so nothing can be lost by a later save.
      const backup = backupStoreFile(CRM_RECORDS_PATH, "malformed");
      const where = backup.ok && backup.path ? `backups/${path.basename(backup.path)}` : `no backup could be made (${backup.reason})`;
      crmUnavailable = { code: "CRM_STORE_UNAVAILABLE", reason: bad,
        error: `The CRM is switched off: its data file could not be read. A copy was kept in ${where}. The rest of the dashboard is not affected.` };
      return;
    }
  }
  let sequence = null;
  if (fs.existsSync(CRM_SEQUENCE_PATH)) { try { sequence = JSON.parse(fs.readFileSync(CRM_SEQUENCE_PATH, "utf8")); } catch { sequence = null; } }
  // Only a `crm` entry that names a record id is evidence that records existed. Since round 1b the CRM also
  // audits settings writes (the rate) under `crm`, with no record id; counting those would switch the CRM off
  // over a lost sequence file although no id was ever issued (verification finding, 22 Sep).
  const crmAudit = auditLog.filter((entry) => entry?.category === "crm" && Number(entry?.facts?.recordId) > 0);
  const ledgerMaxRecordId = crmAudit.reduce((max, entry) => Math.max(max, Number(entry?.facts?.recordId) || 0), 0);
  const decision = decideCrmSequence({ sequence, records, ledgerMaxRecordId, hasCrmAudit: crmAudit.length > 0,
    init: process.env.CRM_SEQUENCE_INIT === "1" });
  if (!decision.ok) { crmUnavailable = { code: decision.code, reason: decision.reason, error: CRM_ERRORS[decision.code] }; return; }
  if (decision.write && !writeStoreFile(CRM_SEQUENCE_PATH, { highWater: decision.highWater }, { atomic: true })) {
    crmUnavailable = { code: "CRM_SEQUENCE_UNAVAILABLE", reason: "crm-sequence.json could not be written", error: CRM_ERRORS.CRM_SEQUENCE_UNAVAILABLE };
    return;
  }
  crmRecords = records;
  crmHighWater = decision.highWater;
})();
console.log(CRM_ROLLOUT === "all"
  ? "[crm] rollout=all — the CRM is visible to every account holding a CRM capability."
  : "[crm] rollout=admin — the CRM is visible to the Administrator only.");
console.log(crmUnavailable
  ? `[crm] store=unavailable (${crmUnavailable.code}: ${crmUnavailable.reason})`
  : `[crm] store=ready records=${crmRecords.length} highWater=${crmHighWater}`);
// Round 4b: the handover's Odoo-write switch, one line per boot. It deliberately never carries the write-gate
// verdict tag, which the deploy guard requires on exactly one line.
console.log(CRM_HANDOVER_ODOO_WRITES
  ? "[crm] handover Odoo writes=on"
  : "[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly \"on\")");

// ══ ROUND 1b (contract docs/branches/t1-new-crm-r1b.md §1) ═══════════════════════════════════════
//
// SERVICE TEMPLATE IDS (§1.2, Q89). Every template gets a permanent id that the CRM links to, so a rename
// changes only the name the CRM shows. The existing project-creation paths are NOT touched: they still find
// a template by name until round 4a (the operator's condition; 7 live VAT clients depend on it).
//
// The write is CHECKED: writeStoreFile's return is read directly, atomic. (saveServiceTemplates was not used because
// it then reported success on a failed write; since the verification fixes it is atomic and returns the outcome, and
// this block still reads the result itself.) If the backup or the write fails, the ids are taken back out of memory. An id
// that is not on disk would vanish on restart and leave every opportunity that linked it dangling.
(function ensureServiceTemplateIds() {
  // EXACTLY ONE boot line (contract §1.2), whatever the combination: the assignment outcome, with any duplicated
  // ids appended to the same line. The first version printed only the duplicate line after a successful
  // assignment (hiding that the file was rewritten) and one line per duplicated id (verification finding).
  // "id(s)" is literal, as "template(s)" is in the second form: the contract's lines are printed as written.
  const found = templateIdProblems(projectTemplates);
  const withIds = () => projectTemplates.filter((t) => isTemplateId(t?.id)).length;
  const duplicates = () => (found.duplicated.length
    ? `; duplicate id(s) ${found.duplicated.map((id) => `${id} on ${projectTemplates.filter((t) => t?.id === id).length} templates`).join(", ")} — those templates are not offered to the CRM`
    : "");
  const say = (line, isError) => (isError || found.duplicated.length ? console.error : console.log)(`[crm] service templates: ${line}${duplicates()}`);
  const missing = found.missing.map((i) => projectTemplates[i]).filter((t) => t && typeof t === "object" && !Array.isArray(t));
  if (!missing.length) { say(`${withIds()} with ids, 0 assigned now`, false); return; }
  const backup = backupStoreFile(SERVICE_TEMPLATES_PATH, "template-ids");
  if (!backup.ok) {
    say(`ids NOT assigned (backup failed: ${backup.reason}) — ${missing.length} template(s) are not offered to the CRM`, true);
    return;
  }
  for (const t of missing) t.id = newTemplateId();
  if (!writeStoreFile(SERVICE_TEMPLATES_PATH, projectTemplates, { atomic: true })) {
    for (const t of missing) delete t.id;
    say(`ids NOT assigned (the write failed) — ${missing.length} template(s) are not offered to the CRM`, true);
    return;
  }
  say(`${withIds()} with ids, ${missing.length} assigned now`, false);
})();

// CRM SETTINGS (§1.3): one object, today holding only the Administrator's AED-to-EGP rate. A malformed file
// is backed up and marked unavailable: the rate then reads as unavailable (never as a number), the file is
// not written, and the CRM itself stays on.
const CRM_SETTINGS_PATH = path.join(DATA_DIR, "crm-settings.json");
let crmSettings = { version: 0, exchangeRate: null };
let crmSettingsUnavailable = null; // { reason } while the file cannot be used
(function loadCrmSettings() {
  if (!fs.existsSync(CRM_SETTINGS_PATH)) return;
  let parsed = null; let bad = null;
  try { parsed = JSON.parse(fs.readFileSync(CRM_SETTINGS_PATH, "utf8")); } catch { bad = "the file is not valid JSON"; }
  if (!bad) { const check = validateCrmSettings(parsed); if (check.ok) crmSettings = parsed; else bad = check.reason; }
  if (bad) {
    const backup = backupStoreFile(CRM_SETTINGS_PATH, "malformed");
    crmSettingsUnavailable = { reason: bad, backup: backup.ok && backup.path ? path.basename(backup.path) : null };
  }
})();
console.log(crmSettingsUnavailable
  ? `[crm] settings=unavailable (${crmSettingsUnavailable.reason})`
  : `[crm] settings=ready rate=${crmSettings.exchangeRate ? crmSettings.exchangeRate.rate : "none"}`);

// CRM RENEWAL SETTINGS (rounds 5-6, plan r56 §2.4): fee floor %, suggested uplift %, default notice days; firm-wide,
// Administrator only. They live in their OWN file, never in crm-settings.json: an older build's settings loader
// refuses any extra key there and would then blank the AED rate, so no code in this block reads or writes that file.
// The validator is tolerant (unknown keys are kept, and a write spreads the prior object), so a later round adds a
// key rather than narrowing or widening a known one. An absent file means the defaults (version 0, not stored).
// A malformed file is backed up and marked unavailable: the defaults apply, the file is never written while it is
// unavailable, and the CRM itself stays on. This is the crm-settings.json pattern above.
const CRM_RENEWAL_SETTINGS_PATH = path.join(DATA_DIR, "crm-renewal-settings.json");
let crmRenewalSettings = null; // the stored object, or null while there is no usable file
let crmRenewalSettingsUnavailable = null; // { reason, backup } while the file cannot be used
(function loadCrmRenewalSettings() {
  if (!fs.existsSync(CRM_RENEWAL_SETTINGS_PATH)) return;
  let parsed = null; let bad = null;
  try { parsed = JSON.parse(fs.readFileSync(CRM_RENEWAL_SETTINGS_PATH, "utf8")); } catch { bad = "the file is not valid JSON"; }
  if (!bad) {
    const check = validateCrmRenewalSettings(parsed);
    if (check?.ok) crmRenewalSettings = parsed; else bad = check?.reason || "the file does not hold valid renewal settings";
  }
  if (bad) {
    const backup = backupStoreFile(CRM_RENEWAL_SETTINGS_PATH, "malformed");
    crmRenewalSettingsUnavailable = { reason: bad, backup: backup.ok && backup.path ? path.basename(backup.path) : null };
  }
})();
// One boot line. It never carries the store or settings markers above, which other checks select by substring.
(function logCrmRenewalSettings() {
  if (crmRenewalSettingsUnavailable) {
    console.log(`[crm] renewal-settings=unavailable (${crmRenewalSettingsUnavailable.reason})`);
    return;
  }
  const v = renewalSettingsValues(crmRenewalSettings, null);
  console.log(`[crm] renewal-settings=ready floor=${v.feeFloorPercent} uplift=${v.suggestedUpliftPercent} notice=${v.defaultNoticeDays} (${crmRenewalSettings ? `stored v${crmRenewalSettings.version}` : "defaults"})`);
})();
// The G9 answer (and route 18's). Like the rate read, it never carries updatedByAccountId.
function crmRenewalSettingsPublic() {
  const v = renewalSettingsValues(crmRenewalSettings, crmRenewalSettingsUnavailable);
  const pick = (o) => ({ feeFloorPercent: o.feeFloorPercent, suggestedUpliftPercent: o.suggestedUpliftPercent, defaultNoticeDays: o.defaultNoticeDays });
  const bound = (key) => {
    const b = CRM_RENEWAL_SETTINGS_BOUNDS[key];
    return Array.isArray(b) ? [b[0], b[1]] : [b.min, b.max];
  };
  return { available: !crmRenewalSettingsUnavailable, stored: Boolean(crmRenewalSettings),
    version: crmRenewalSettings ? crmRenewalSettings.version : 0,
    values: pick(v), defaults: pick(CRM_RENEWAL_SETTINGS_DEFAULTS),
    bounds: { feeFloorPercent: bound("feeFloorPercent"), suggestedUpliftPercent: bound("suggestedUpliftPercent"), defaultNoticeDays: bound("defaultNoticeDays") },
    updatedAt: crmRenewalSettings ? crmRenewalSettings.updatedAt : null };
}

// An id is issued only after the raised mark is on disk: an id issued but not recorded is an id issued
// twice (the account-sequence rule). If the record write then fails, the id is simply never used.
function crmAllocateId() {
  const next = crmHighWater + 1;
  if (!writeStoreFile(CRM_SEQUENCE_PATH, { highWater: next }, { atomic: true })) return null;
  crmHighWater = next;
  return next;
}
function crmFail(res, status, code, extra = {}) {
  res.status(status).json({ code, error: CRM_ERRORS[code], ...extra });
}
// One company decision for every CRM verb (contract 1.4). The exact Administrator names a company from the
// host's configured pair; everyone else acts in their own company, and naming another one is refused.
function crmCompany(req, requested) {
  const isAdmin = isExactAdministrator(req.account);
  if (!isAdmin) {
    // A non-admin may name only their OWN company, wherever it is named: the query or the body, on every
    // verb. (PATCH once checked the body alone; the matrix caught a query-named foreign company passing.)
    for (const named of [req.query?.companyId, req.body?.companyId]) {
      const decision = resolveCrmCompany({ isAdmin: false, accountCompanyId: req.account?.companyId, requested: named, pair: CRM_COMPANY_PAIR });
      if (!decision.ok) return decision;
    }
  }
  return resolveCrmCompany({ isAdmin, accountCompanyId: req.account?.companyId, requested, pair: CRM_COMPANY_PAIR });
}
const crmHoldsAny = (account) => CRM_CAPABILITY_KEYS.some((key) => accountCan(account, key));
// Client Handler eligibility (Q10): an active, non-client account in the SAME company holding crmPipeline or
// crmFull (CRM_HANDLER_KEYS). The round-2/3 keys (Start work, Sign, the handover queue) do not make a Client
// Handler, so a handover-only account passes the gate but is not offered here. The rollout switch is
// deliberately ignored here: it hides the screen, not the assignment.
function crmEligibleHandler(rawId, companyId) {
  if (!Number.isSafeInteger(rawId) || rawId <= 0) return null;
  const account = accounts.find((row) => Number(row.id) === rawId);
  if (!account || account.status !== "active" || account.roleKey === "client") return null;
  if (!sameCompany(account, companyId) || !CRM_HANDLER_KEYS.some((key) => accountCan(account, key))) return null;
  return account;
}
const crmClientsOf = (companyId) => crmRecords.filter((r) => r.kind === "client" && r.companyId === companyId);
// Round 2: the status is computed from the client's engagements (Q26; cancelled ones are ignored), and the
// summary lists what is running now. `engagements` is the client's engagements when the caller already grouped
// them (GET /clients); null looks them up, so every single-record answer carries the same computed status.
function crmClientPublic(record, engagements = null) {
  const handler = accounts.find((row) => Number(row.id) === Number(record.clientHandlerAccountId));
  const list = Array.isArray(engagements) ? engagements : crmRecords.filter((r) => r.kind === "engagement" && r.clientId === record.id);
  const status = crmClientStatus(list, crmToday(Date.now()));
  const running = crmEngagementRunning(list);
  return {
    id: record.id, companyId: record.companyId, name: record.name, dubai: record.dubai,
    clientHandlerAccountId: record.clientHandlerAccountId, clientHandlerName: handler ? String(handler.name || "") : null,
    odooPartnerId: record.odooPartnerId, archived: record.archived,
    // Round 8: left out of the Today and Reports figures (the Administrator's choice); an absent key is false.
    excludeFromFigures: record.excludeFromFigures === true,
    status, statusLabel: CRM_LABELS[CRM_CLIENT_STATUS[status]],
    engagementSummary: {
      running: running.map((e) => {
        const t = crmTemplateById(e.templateId);
        return { engagementId: e.id, templateId: e.templateId, serviceName: t ? String(t.name || "") : null, state: e.state };
      }),
      services: running.length,
      // A totals object (annualised, per currency), never one sum across currencies.
      recurring: pipelineTotals(running.filter((e) => e.sale?.type === "recurring"), crmExchangeRatePublic()),
    },
    version: record.version, createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}
// CRM clients whose key matches `key` exactly or nearly, in one company. `exceptId` leaves a record out.
function crmClientMatches(companyId, key, exceptId = null) {
  const out = [];
  for (const r of crmClientsOf(companyId)) {
    if (r.id === exceptId) continue;
    const match = classifyClientMatch(key, r.nameKey);
    if (match) out.push({ id: r.id, name: r.name, match, archived: r.archived });
  }
  return out;
}
// The firm's own company partners are never client candidates.
async function crmFirmPartnerIds() {
  const rows = await crmOdoo("res.company", "search_read", [[]], { fields: ["partner_id"], limit: 50 });
  return new Set((rows || []).map((row) => (Array.isArray(row.partner_id) ? Number(row.partner_id[0]) : null)).filter(Boolean));
}
// Read-only Odoo candidates for search-before-create (Q11): company partners of THIS company only.
// The `ilike` token comes from the name AS TYPED (marks and tatweel removed, no letter folded); the candidates it
// finds are then compared by key (contract §12.1.2).
async function crmOdooCandidates(companyId, key, typed) {
  const token = odooSearchToken(normalizeClientNameAsTyped(typed));
  if (!token) return { available: true, partners: [] };
  try {
    const [rows, firm] = await Promise.all([
      crmOdoo("res.partner", "search_read",
        [[["is_company", "=", true], ["company_id", "=", companyId], ["name", "ilike", token]]],
        { fields: ["id", "name", "company_id", "is_company"], limit: 50 }),
      crmFirmPartnerIds(),
    ]);
    const partners = [];
    for (const row of rows || []) {
      const id = Number(row?.id);
      if (!Number.isSafeInteger(id) || id <= 0 || firm.has(id) || row.is_company !== true) continue;
      if (!Array.isArray(row.company_id) || Number(row.company_id[0]) !== companyId) continue;
      const linked = crmClientsOf(companyId).find((r) => r.odooPartnerId === id);
      partners.push({ id, name: String(row.name || ""), match: classifyClientMatch(key, normalizeClientName(row.name)),
        linkedClientId: linked ? linked.id : null });
    }
    return { available: true, partners: partners.slice(0, 50) };
  } catch (error) {
    console.error("[crm] Odoo client search failed:", error.message);
    return { available: false, partners: [] };
  }
}
// Rollout (operator decision 7): until CRM_ROLLOUT=all, the CRM exists for the exact Administrator only.
// ONE function answers it, for the gate below AND for resolvedCapabilities, so the page and the API
// cannot disagree about who can see the CRM.
function crmReleasedFor(account) {
  return CRM_ROLLOUT === "all" || isExactAdministrator(account);
}
function crmVisibleCapabilities(account, capabilities) {
  if (crmReleasedFor(account)) return capabilities;
  return Object.freeze(capabilities.filter((key) => !CRM_CAPABILITY_KEYS.includes(key)));
}
// Handler notification: by account id, same company (already checked), never undoing the write it follows.
// While the CRM is not released nobody is notified, so the Administrator's trial records do not reach staff.
function crmNotifyHandler(req, record, handler) {
  if (CRM_ROLLOUT !== "all") return "suppressed";
  if (Number(handler.id) === Number(req.account?.id)) return "self";
  try {
    pushNotification({ type: "crm_client_handler", audience: "all", targetAccountId: handler.id,
      message: CRM_NOTIFICATIONS.clientHandler(record.name),
      dedupeKey: `crm:client:${record.id}:handler:${handler.id}:v${record.version}` });
    return "sent";
  } catch (error) {
    console.error(`[crm] handler notification for client #${record.id} failed:`, error.message);
    return "failed";
  }
}
function crmCommit(req, { apply, restore, message, facts }) {
  return localMutationWithAudit(req, { storePath: CRM_RECORDS_PATH, nextValue: () => crmRecords, apply, restore,
    category: "crm", message, facts });
}
const crmSessionNamed = (req) => Boolean(String(req.account?.name || "").trim());

// THE GATE (contract 1.3), after the /integrations layers (sign-in, client deny, staff read scope).
app.use("/integrations/crm", (req, res, next) => {
  if (!req.account) { res.status(401).json({ error: "Sign in required." }); return; }
  if (!crmReleasedFor(req.account)) { crmFail(res, 403, "CRM_NOT_RELEASED"); return; }
  if (!crmHoldsAny(req.account)) { crmFail(res, 403, "CAPABILITY_DISABLED"); return; }
  if (crmUnavailable) {
    // Ticket 1900: the retire is a refusal that names the cause (409 with the CRM's own code), as /materialize answers
    // a CRM delivery row; it records on the CRM store, so it cannot run without it. Every other CRM route: 503 as before.
    const status = req.method === "POST" && /^\/delivery-rows\/[^/]+\/retire\/?$/.test(req.path) ? 409 : 503;
    res.status(status).json({ code: crmUnavailable.code, error: crmUnavailable.error }); return;
  }
  next();
});

app.get("/integrations/crm/clients", (req, res) => {
  if (!accountCan(req.account, "crmFull")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  const company = crmCompany(req, req.query?.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const includeArchived = req.query?.includeArchived === "1";
  // The company's engagements, grouped by client once (not one scan of the store per client).
  const byClient = new Map();
  for (const r of crmRecords) {
    if (r.kind !== "engagement" || r.companyId !== company.companyId) continue;
    const list = byClient.get(r.clientId);
    if (list) list.push(r); else byClient.set(r.clientId, [r]);
  }
  const clients = crmClientsOf(company.companyId)
    .filter((r) => includeArchived || !r.archived)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
    .map((r) => crmClientPublic(r, byClient.get(r.id) || []));
  res.json({ companyId: company.companyId, clients });
});

app.get("/integrations/crm/clients/search", async (req, res) => {
  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  const company = crmCompany(req, req.query?.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const query = validateSearchQuery(req.query?.q);
  if (!query.ok) return crmFail(res, 400, "QUERY_INVALID");
  const key = normalizeClientName(query.value);
  const crm = crmClientMatches(company.companyId, key);
  const odoo = await crmOdooCandidates(company.companyId, key, query.value);
  res.json({ companyId: company.companyId, query: query.value, crm, odoo });
});

app.get("/integrations/crm/client-handlers", (req, res) => {
  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  const company = crmCompany(req, req.query?.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const handlers = accounts
    .filter((a) => crmEligibleHandler(Number(a.id), company.companyId))
    .map((a) => ({ id: Number(a.id), name: String(a.name || "") }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  res.json({ companyId: company.companyId, handlers });
});

app.post("/integrations/crm/clients", async (req, res) => {
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const company = crmCompany(req, b.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const companyId = company.companyId;
  const name = validateClientName(b.name);
  if (!name.ok) return crmFail(res, 400, name.code);
  if (b.dubai !== undefined && typeof b.dubai !== "boolean") return crmFail(res, 400, "FIELD_INVALID");
  // confirmNear is a confirmation only when it is exactly true; anything else is simply not one (contract).
  if (!crmEligibleHandler(b.clientHandlerAccountId, companyId)) return crmFail(res, 400, "HANDLER_INVALID");
  const key = name.key;
  const earlyDuplicate = crmClientMatches(companyId, key).find((m) => m.match === "exact");
  if (earlyDuplicate) return crmFail(res, 409, "DUPLICATE_CLIENT", { existingClientId: earlyDuplicate.id });

  // Odoo, read-only. Anything that cannot be checked is refused: an unchecked create is how duplicates start.
  let partnerId = null; let odooNear = [];
  const wantsLink = b.odooPartnerId !== undefined && b.odooPartnerId !== null;
  if (wantsLink) {
    if (!Number.isSafeInteger(b.odooPartnerId) || b.odooPartnerId <= 0) return crmFail(res, 400, "PARTNER_INVALID");
    let partner = null; let firm = null;
    try {
      [partner, firm] = await Promise.all([
        crmOdoo("res.partner", "read", [[b.odooPartnerId]], { fields: ["id", "name", "is_company", "company_id", "active"] }).then((rows) => (rows || [])[0] || null),
        crmFirmPartnerIds(),
      ]);
    } catch (error) {
      console.error("[crm] Odoo partner read failed:", error.message);
      return crmFail(res, 503, "ODOO_UNAVAILABLE");
    }
    if (!partner || Number(partner.id) !== b.odooPartnerId || partner.is_company !== true || partner.active === false
      || !Array.isArray(partner.company_id) || Number(partner.company_id[0]) !== companyId || firm.has(b.odooPartnerId)) {
      return crmFail(res, 400, "PARTNER_INVALID");
    }
    partnerId = b.odooPartnerId;
  } else {
    const odoo = await crmOdooCandidates(companyId, key, name.value);
    if (!odoo.available) return crmFail(res, 503, "ODOO_UNAVAILABLE");
    const exact = odoo.partners.filter((p) => p.match === "exact");
    if (exact.length) return crmFail(res, 409, "ODOO_CLIENT_EXISTS", { partners: exact.map((p) => ({ id: p.id, name: p.name })) });
    odooNear = odoo.partners.filter((p) => p.match === "near");
  }

  // ONE SYNCHRONOUS SECTION from here to the write: every check that another request could have changed
  // during the awaits above is taken again, and nothing yields before the record is on disk.
  const handler = crmEligibleHandler(b.clientHandlerAccountId, companyId);
  if (!handler) return crmFail(res, 400, "HANDLER_INVALID");
  const matches = crmClientMatches(companyId, key);
  const duplicate = matches.find((m) => m.match === "exact");
  if (duplicate) return crmFail(res, 409, "DUPLICATE_CLIENT", { existingClientId: duplicate.id });
  if (partnerId !== null) {
    const linked = crmClientsOf(companyId).find((r) => r.odooPartnerId === partnerId);
    if (linked) return crmFail(res, 409, "PARTNER_ALREADY_LINKED", { existingClientId: linked.id });
  }
  const near = [
    ...matches.filter((m) => m.match === "near").map((m) => ({ source: "crm", id: m.id, name: m.name })),
    ...odooNear.map((p) => ({ source: "odoo", id: p.id, name: p.name })),
  ];
  if (near.length && b.confirmNear !== true) return crmFail(res, 409, "NEAR_MATCH", { candidates: near });
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const id = crmAllocateId();
  if (id === null) return crmFail(res, 500, "SAVE_FAILED");
  const now = new Date().toISOString();
  const actorId = Number(req.account.id);
  const record = { kind: "client", id, companyId, name: name.value, nameKey: key, dubai: b.dubai === true,
    clientHandlerAccountId: Number(handler.id), odooPartnerId: partnerId, archived: false, version: 1,
    createdAt: now, createdByAccountId: actorId, updatedAt: now, updatedByAccountId: actorId };
  const saved = crmCommit(req, {
    apply: () => { crmRecords.push(record); },
    restore: () => { const at = crmRecords.indexOf(record); if (at >= 0) crmRecords.splice(at, 1); },
    message: `created CRM client #${id}`,
    facts: { recordId: id, companyId, clientHandlerAccountId: record.clientHandlerAccountId, dubai: record.dubai, odooPartnerId: partnerId },
  });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  crmNotifyHandler(req, record, handler);
  res.status(201).json({ client: crmClientPublic(record) });
});

// PATCH has no await at all: every check and the write happen in one synchronous section.
app.patch("/integrations/crm/clients/:id", (req, res) => {
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const isAdmin = isExactAdministrator(req.account);
  if (!isAdmin) {
    const company = crmCompany(req, b.companyId);
    if (!company.ok) return crmFail(res, company.status, company.code);
  }
  const rawId = String(req.params.id || "");
  const id = /^[1-9][0-9]*$/.test(rawId) ? Number(rawId) : null;
  const record = id !== null ? crmRecords.find((r) => r.kind === "client" && r.id === id) : null;
  if (!record || (!isAdmin && !sameCompany(req.account, record.companyId))) return crmFail(res, 404, "NOT_FOUND");
  if (!Number.isSafeInteger(b.version)) return crmFail(res, 400, "VERSION_REQUIRED");
  if (b.version !== record.version) return crmFail(res, 409, "VERSION_CONFLICT", { currentVersion: record.version });
  if (Object.prototype.hasOwnProperty.call(b, "odooPartnerId")) return crmFail(res, 400, "FIELD_NOT_EDITABLE");
  // Round 8: only the exact Administrator leaves a client out of the figures, or counts it again.
  if (!isAdmin && Object.prototype.hasOwnProperty.call(b, "excludeFromFigures")) return crmFail(res, 400, "FIELD_NOT_EDITABLE");
  const EDITABLE = ["name", "dubai", "clientHandlerAccountId", "archived", "excludeFromFigures"];
  const present = EDITABLE.filter((field) => Object.prototype.hasOwnProperty.call(b, field));
  if (!present.length) return crmFail(res, 400, "NO_CHANGES");
  const next = {};
  if (present.includes("name")) {
    const name = validateClientName(b.name);
    if (!name.ok) return crmFail(res, 400, name.code);
    next.name = name.value; next.nameKey = name.key;
  }
  // Written out field by field, not through a computed key, so the clientId write-site sweep
  // (docs/clientid-write-sites.mjs) can verify this assignment rather than report it as unverifiable.
  if (present.includes("dubai")) {
    if (typeof b.dubai !== "boolean") return crmFail(res, 400, "FIELD_INVALID");
    next.dubai = b.dubai;
  }
  if (present.includes("archived")) {
    if (typeof b.archived !== "boolean") return crmFail(res, 400, "FIELD_INVALID");
    next.archived = b.archived;
  }
  if (present.includes("excludeFromFigures")) {
    if (typeof b.excludeFromFigures !== "boolean") return crmFail(res, 400, "FIELD_INVALID");
    next.excludeFromFigures = b.excludeFromFigures;
  }
  let newHandler = null;
  if (present.includes("clientHandlerAccountId")) {
    newHandler = crmEligibleHandler(b.clientHandlerAccountId, record.companyId);
    if (!newHandler) return crmFail(res, 400, "HANDLER_INVALID");
    next.clientHandlerAccountId = Number(newHandler.id);
  }
  if (next.name !== undefined && next.nameKey !== record.nameKey) {
    const matches = crmClientMatches(record.companyId, next.nameKey, record.id);
    const duplicate = matches.find((m) => m.match === "exact");
    if (duplicate) return crmFail(res, 409, "DUPLICATE_CLIENT", { existingClientId: duplicate.id });
    const near = matches.filter((m) => m.match === "near").map((m) => ({ source: "crm", id: m.id, name: m.name }));
    if (near.length && b.confirmNear !== true) return crmFail(res, 409, "NEAR_MATCH", { candidates: near });
  }
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  // A client stored before round 8 has no excludeFromFigures key: it compares as false.
  const current = (field) => (field === "excludeFromFigures" ? record.excludeFromFigures === true : record[field]);
  const changed = Object.keys(next).filter((field) => field !== "nameKey" && next[field] !== current(field));
  const excludeFromFigures = next.excludeFromFigures ?? current("excludeFromFigures");
  const prior = { ...record };
  const saved = crmCommit(req, {
    apply: () => { Object.assign(record, next, { version: record.version + 1, updatedAt: new Date().toISOString(), updatedByAccountId: Number(req.account.id) }); },
    // Restored whole: a key the write added (excludeFromFigures, on a client stored without it) is removed again.
    restore: () => { for (const key of Object.keys(record)) delete record[key]; Object.assign(record, prior); },
    message: `updated CRM client #${record.id}`,
    facts: { recordId: record.id, companyId: record.companyId, changed, excludeFromFigures },
  });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  if (newHandler && Number(newHandler.id) !== Number(prior.clientHandlerAccountId)) crmNotifyHandler(req, record, newHandler);
  res.json({ client: crmClientPublic(record) });
});

// ── Round 1b helpers ───────────────────────────────────────────────────────────────────────────
const crmHas = (body, key) => Object.prototype.hasOwnProperty.call(body, key);
const CRM_SALE_TYPE_KEYS = new Set(["recurring", "one_time"]);
// The CRM's fields on a template: each a valid key or null. Absent means both null.
function crmTemplateFields(t) {
  const family = CRM_FAMILY_KEYS.has(t?.crm?.family) ? t.crm.family : null;
  const suggestedType = CRM_SALE_TYPE_KEYS.has(t?.crm?.suggestedType) ? t.crm.suggestedType : null;
  return { family, suggestedType };
}
// A template addressed by its permanent id: only a well-formed id held by exactly ONE template. A duplicated
// id is never resolved, because which template an opportunity meant cannot be known.
function crmTemplateById(id) {
  if (!isTemplateId(id)) return null;
  const hits = projectTemplates.filter((t) => t && t.id === id);
  return hits.length === 1 ? hits[0] : null;
}
function crmTemplateReady(t) {
  const fields = crmTemplateFields(t);
  return Boolean(t) && !t.archived && fields.family !== null && fields.suggestedType !== null;
}
function crmServicePublic(t) {
  const fields = crmTemplateFields(t);
  return { id: t.id, name: String(t.name || ""), family: fields.family, suggestedType: fields.suggestedType,
    archived: Boolean(t.archived), ready: crmTemplateReady(t) };
}
function crmExchangeRatePublic() {
  const x = crmSettingsUnavailable ? null : crmSettings.exchangeRate;
  return x ? { rate: x.rate, scaled: x.scaled, asOf: x.asOf, updatedAt: x.updatedAt } : null;
}
const crmClientById = (id) => crmRecords.find((r) => r.kind === "client" && r.id === id) || null;
// Open means not lost AND not signed (round 2): a signed deal lives on as its engagement, so a new lead for the
// same client and service may start. A deal with only a provisional engagement is still open.
const crmOpenOpportunityFor = (clientId, templateId, exceptId = null) => crmRecords.find((r) => r.kind === "opportunity"
  && r.clientId === clientId && r.templateId === templateId && r.lost === null && r.id !== exceptId
  && !CRM_SIGNED_STATES.includes(engagementForOpportunity(crmRecords, r.id)?.state)) || null;
// `byOpp` maps an opportunity id to its non-cancelled engagement when the caller built it once for a list; null
// looks the engagement up, so every answer that returns one opportunity carries `engagement` too (a card the
// page replaces whole must not lose its Work started or signed state).
function crmOpportunityPublic(o, nowMs = Date.now(), byOpp = null) {
  const client = crmClientById(o.clientId);
  const t = crmTemplateById(o.templateId);
  const days = daysInStage(o.history, nowMs);
  const e = byOpp ? (byOpp.get(o.id) || null) : engagementForOpportunity(crmRecords, o.id);
  return {
    id: o.id, companyId: o.companyId, clientId: o.clientId,
    clientName: client ? client.name : null, clientDubai: client ? client.dubai : false,
    clientArchived: client ? client.archived === true : false,
    templateId: o.templateId, serviceName: t ? String(t.name || "") : null, family: t ? crmTemplateFields(t).family : null,
    serviceArchived: t ? Boolean(t.archived) : false, serviceMissing: !t,
    source: o.source, type: o.sale.type, basis: o.sale.basis, amount: o.sale.amount, currency: o.sale.currency,
    annualValue: annualValue(o.sale), stage: o.stage, term: o.term, lost: o.lost,
    existingAtCreation: o.existingAtCreation, daysInStage: days, stalled: !o.lost && days > CRM_STALL_DAYS,
    batchId: o.batchId, history: o.history, version: o.version, createdAt: o.createdAt, updatedAt: o.updatedAt,
    engagement: e ? { id: e.id, state: e.state, version: e.version, workStartedAt: e.workStartedAt ?? null,
      signedAt: e.signedAt ?? null, signed: CRM_SIGNED_STATES.includes(e.state) } : null,
  };
}
// Refusals that are conflicts with the record's state answer 409; every other refusal here is 400.
const CRM_CONFLICT_CODES = new Set(["OPPORTUNITY_LOST", "OPPORTUNITY_NOT_LOST", "STAGE_LOCKED", "OPEN_OPPORTUNITY_EXISTS", "VERSION_CONFLICT"]);
const crmRefuse = (res, code, extra = {}) => crmFail(res, CRM_CONFLICT_CODES.has(code) ? 409 : 400, code, extra);

// §1.6: is this client EXISTING (→ Assessment)? (1) a CRM engagement that is not cancelled (round 2; checked
// first, with no Odoo call, so a client with no linked partner counts too). A cancelled one does not count: in
// rounds 2-3 it exists only because its opportunity was marked lost, and a client with only lost opportunities is
// new (Q12); (2) a delivery engagement row for its linked Odoo client, any status; (3) Odoo reports a project for
// that client (read-only; archived projects count). { ok:false } when step 3 cannot be read. Step 3 is a
// search_read of one id, not a search_count: the CRM's Odoo wrapper allows search_read and read only (round
// 1a's audit), and one row answers "at least one project" as well as a count does.
async function crmClientIsExisting(client) {
  if (crmRecords.some((r) => r.kind === "engagement" && r.clientId === client.id && r.state !== "cancelled")) return { ok: true, existing: true };
  const partnerId = client.odooPartnerId;
  if (partnerId === null) return { ok: true, existing: false };
  if (engagements.some((e) => Number(e?.clientId) === partnerId)) return { ok: true, existing: true };
  try {
    const rows = await crmOdoo("project.project", "search_read",
      [[["partner_id", "child_of", partnerId], ["active", "in", [true, false]]]], { fields: ["id"], limit: 1 });
    return { ok: true, existing: Array.isArray(rows) && rows.length > 0 };
  } catch (error) {
    console.error(`[crm] project count for client #${client.id} failed:`, error.message);
    return { ok: false };
  }
}

// Route 5's checks after the company decision (contract §1.8 table, rows 2 onwards), in order. Run once
// before the Odoo await and AGAIN after it, in the synchronous section, so a request that raced this one
// across the await cannot slip past a check it would now fail.
function crmCheckCreate(b, companyId) {
  const clientId = b.clientId;
  const client = Number.isSafeInteger(clientId) && clientId > 0 ? crmClientById(clientId) : null;
  if (!client || client.companyId !== companyId) return { fail: ["CLIENT_INVALID"] };
  if (client.archived) return { fail: ["CLIENT_ARCHIVED"] };
  if (!CRM_SOURCE_KEYS.has(b.source)) return { fail: ["FIELD_INVALID"] };
  if (!Array.isArray(b.services) || b.services.length < 1 || b.services.length > CRM_SERVICES_MAX) return { fail: ["SERVICES_INVALID"] };
  const items = []; const seen = new Set();
  for (let index = 0; index < b.services.length; index++) {
    const item = b.services[index] && typeof b.services[index] === "object" && !Array.isArray(b.services[index]) ? b.services[index] : {};
    const t = crmTemplateById(item.templateId);
    if (!t) return { fail: ["SERVICE_UNKNOWN", { index }] };
    if (!crmTemplateReady(t)) return { fail: ["SERVICE_NOT_READY", { index }] };
    if (seen.has(t.id)) return { fail: ["SERVICE_DUPLICATED", { index }] };
    seen.add(t.id);
    // Q88: a Dubai client's currency defaults to AED; each sale may name its own.
    const currency = crmHas(item, "currency") ? item.currency : (client.dubai ? "AED" : "EGP");
    const sale = validateSale({ type: item.type, basis: item.basis, amount: item.amount, currency });
    if (!sale.ok) return { fail: [sale.code, { index }] };
    const open = crmOpenOpportunityFor(client.id, t.id);
    if (open) return { fail: ["OPEN_OPPORTUNITY_EXISTS", { index, opportunityId: open.id }] };
    items.push({ templateId: t.id, sale: sale.value });
  }
  return { client, items };
}
// Raise the mark by `count` in ONE write, before any of the ids is used (the 1a sequence rule).
function crmAllocateIds(count) {
  const first = crmHighWater + 1; const last = crmHighWater + count;
  if (!writeStoreFile(CRM_SEQUENCE_PATH, { highWater: last }, { atomic: true })) return null;
  crmHighWater = last;
  return Array.from({ length: count }, (_, i) => first + i);
}
// One notification per lead to the client's Client Handler, by account id; the 1a rule (rollout `all` only,
// never to the caller, and a failure never undoes the write).
function crmNotifyNewOpportunities(req, client, records) {
  if (CRM_ROLLOUT !== "all") return "suppressed";
  // The STORED handler is re-checked with the same rule that chose them (active, not a client account, in the
  // client's company, holding a CRM capability). A handler moved to the other company since the client was
  // saved must not be told about this company's lead (verification finding, 22 Sep); nobody is notified then.
  const handler = crmEligibleHandler(Number(client.clientHandlerAccountId), client.companyId);
  if (!handler) {
    console.error(`[crm] client #${client.id}'s Client Handler (account ${client.clientHandlerAccountId}) is no longer eligible; the lead was saved and nobody was notified`);
    return "no-handler";
  }
  if (Number(handler.id) === Number(req.account?.id)) return "self";
  try {
    pushNotification({ type: "crm_opportunity", audience: "all", targetAccountId: handler.id,
      message: CRM_NOTIFICATIONS.newOpportunities(client.name, records.length),
      dedupeKey: `crm:batch:${records[0].batchId}:handler:${handler.id}` });
    return "sent";
  } catch (error) {
    console.error(`[crm] opportunity notification for batch #${records[0].batchId} failed:`, error.message);
    return "failed";
  }
}
// The id routes (6-9) all begin here: the company, the record, the version. Answers and returns null on
// refusal. The Administrator may address a record in either company; anyone else gets 404 for a record in
// the other company, exactly as for a missing id, so ids cannot be probed.
function crmOpportunityAddressed(req, res, b) {
  const isAdmin = isExactAdministrator(req.account);
  if (!isAdmin) {
    const company = crmCompany(req, b.companyId);
    if (!company.ok) { crmFail(res, company.status, company.code); return null; }
  }
  const rawId = String(req.params.id || "");
  const id = /^[1-9][0-9]*$/.test(rawId) ? Number(rawId) : null;
  const record = id !== null ? crmRecords.find((r) => r.kind === "opportunity" && r.id === id) : null;
  if (!record || (!isAdmin && !sameCompany(req.account, record.companyId))) { crmFail(res, 404, "NOT_FOUND"); return null; }
  if (!Number.isSafeInteger(b.version)) { crmFail(res, 400, "VERSION_REQUIRED"); return null; }
  if (b.version !== record.version) { crmFail(res, 409, "VERSION_CONFLICT", { currentVersion: record.version }); return null; }
  return record;
}
// The engagement id routes (W3-W5, rounds 2-3) begin here, with the same rule for an engagement: the Administrator
// may address one in either company; anyone else gets 404 for the other company's, exactly as for a missing id.
// It lives in this file, not in the engagement module, so the Administrator boundaries stay countable in one place.
function crmEngagementAddressed(req, res, b) {
  const isAdmin = isExactAdministrator(req.account);
  if (!isAdmin) {
    const company = crmCompany(req, b.companyId);
    if (!company.ok) { crmFail(res, company.status, company.code); return null; }
  }
  const rawId = String(req.params.id || "");
  const id = /^[1-9][0-9]*$/.test(rawId) ? Number(rawId) : null;
  const record = id !== null ? crmRecords.find((r) => r.kind === "engagement" && r.id === id) : null;
  if (!record || (!isAdmin && !sameCompany(req.account, record.companyId))) { crmFail(res, 404, "NOT_FOUND"); return null; }
  if (!Number.isSafeInteger(b.version)) { crmFail(res, 400, "VERSION_REQUIRED"); return null; }
  if (b.version !== record.version) { crmFail(res, 409, "VERSION_CONFLICT", { currentVersion: record.version }); return null; }
  return record;
}
// One write of one opportunity: version + 1, the session actor, one audit entry; restored whole on failure.
function crmSaveOpportunity(req, record, next, message, facts = {}) {
  const prior = structuredClone(record);
  const now = new Date().toISOString();
  return crmCommit(req, {
    apply: () => { Object.assign(record, next, { version: record.version + 1, updatedAt: now, updatedByAccountId: Number(req.account.id) }); },
    restore: () => { for (const key of Object.keys(record)) delete record[key]; Object.assign(record, prior); },
    message, facts: { recordId: record.id, companyId: record.companyId, ...facts },
  });
}
const crmBody = (req) => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

// 1 · the company's opportunities
app.get("/integrations/crm/opportunities", (req, res) => {
  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  const company = crmCompany(req, req.query?.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const includeLost = req.query?.includeLost === "1";
  const includeSigned = req.query?.includeSigned === "1";
  // An archived client's deals are listed only when asked for (operator, 28 Sep), as on the Clients tab.
  const includeArchived = req.query?.includeArchived === "1";
  const nowMs = Date.now();
  // Each opportunity's non-cancelled engagement (at most one; the loader enforces it), found once for the list.
  const byOpp = new Map();
  for (const r of crmRecords) {
    if (r.kind === "engagement" && r.companyId === company.companyId && r.opportunityId && r.state !== "cancelled") byOpp.set(r.opportunityId, r);
  }
  // A signed deal leaves the board (round 2): it is listed only when asked for.
  const opportunities = crmRecords
    .filter((r) => r.kind === "opportunity" && r.companyId === company.companyId && (includeLost || r.lost === null)
      && (includeSigned || !CRM_SIGNED_STATES.includes(byOpp.get(r.id)?.state))
      && (includeArchived || crmClientById(r.clientId)?.archived !== true))
    .sort((a, b) => a.id - b.id)
    .map((r) => crmOpportunityPublic(r, nowMs, byOpp));
  res.json({ companyId: company.companyId, opportunities, exchangeRate: crmExchangeRatePublic() });
});

// 2 · the service list (firm-wide: templates have no company)
app.get("/integrations/crm/services", (req, res) => {
  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  const problems = templateIdProblems(projectTemplates);
  const services = projectTemplates
    .filter((t) => t && isTemplateId(t.id) && !problems.duplicated.includes(t.id))
    .map(crmServicePublic);
  res.json({ services });
});

// 3 · pick an existing client in the lead form
app.get("/integrations/crm/clients/lookup", (req, res) => {
  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  const company = crmCompany(req, req.query?.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const query = validateSearchQuery(req.query?.q);
  if (!query.ok) return crmFail(res, 400, "QUERY_INVALID");
  const key = normalizeClientName(query.value);
  const lower = query.value.toLowerCase();
  const clients = crmClientsOf(company.companyId)
    .filter((r) => !r.archived && ((key && r.nameKey.includes(key)) || r.name.toLowerCase().includes(lower)))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
    .slice(0, 20)
    .map((r) => ({ id: r.id, name: r.name, dubai: r.dubai }));
  res.json({ companyId: company.companyId, clients });
});

// 4 · the rate (firm-wide)
app.get("/integrations/crm/exchange-rate", (req, res) => {
  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  res.json({ available: !crmSettingsUnavailable, version: crmSettings.version, exchangeRate: crmExchangeRatePublic() });
});

// 5 · a lead: one opportunity per service, in one write
app.post("/integrations/crm/opportunities", async (req, res) => {
  const b = crmBody(req);
  const company = crmCompany(req, b.companyId);
  if (!company.ok) return crmFail(res, company.status, company.code);
  const companyId = company.companyId;
  const first = crmCheckCreate(b, companyId);
  if (first.fail) return crmRefuse(res, ...first.fail);
  const existing = await crmClientIsExisting(first.client);
  if (!existing.ok) return crmFail(res, 503, "ODOO_UNAVAILABLE");

  // ONE SYNCHRONOUS SECTION from here to the write: every check is taken again after the await.
  const checked = crmCheckCreate(b, companyId);
  if (checked.fail) return crmRefuse(res, ...checked.fail);
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const ids = crmAllocateIds(checked.items.length);
  if (ids === null) return crmFail(res, 500, "SAVE_FAILED");
  const now = new Date().toISOString();
  const actorId = Number(req.account.id);
  const stage = existing.existing ? "assessment" : "new";
  const batchId = ids[0];
  const records = checked.items.map((item, i) => ({
    kind: "opportunity", id: ids[i], companyId, clientId: checked.client.id, templateId: item.templateId, batchId,
    source: b.source, sale: item.sale, stage, term: null, lost: null, existingAtCreation: existing.existing,
    history: [{ event: "created", stage, at: now, byAccountId: actorId }],
    version: 1, createdAt: now, createdByAccountId: actorId, updatedAt: now, updatedByAccountId: actorId,
  }));
  const saved = crmCommit(req, {
    apply: () => { crmRecords.push(...records); },
    restore: () => { for (const r of records) { const at = crmRecords.indexOf(r); if (at >= 0) crmRecords.splice(at, 1); } },
    message: `created ${records.length} CRM ${records.length === 1 ? "opportunity" : "opportunities"} for client #${checked.client.id}`,
    // recordId is the LARGEST new id, so the sequence's audit-ledger floor covers the whole batch.
    facts: { recordId: ids[ids.length - 1], recordIds: ids, companyId, clientId: checked.client.id, batchId, stage,
      templateIds: records.map((r) => r.templateId) },
  });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  crmNotifyNewOpportunities(req, checked.client, records);
  const nowMs = Date.now();
  res.status(201).json({ opportunities: records.map((r) => crmOpportunityPublic(r, nowMs)) });
});

// 6 · edit the sale, the source or (at Won) the term. No await: one synchronous section.
const CRM_OPPORTUNITY_LOCKED_FIELDS = ["clientId", "templateId", "stage", "lost", "history", "companyId", "batchId", "existingAtCreation"];
const CRM_OPPORTUNITY_EDITABLE_FIELDS = ["type", "basis", "amount", "currency", "source", "term"];
app.patch("/integrations/crm/opportunities/:id", (req, res) => {
  const b = crmBody(req);
  const record = crmOpportunityAddressed(req, res, b);
  if (!record) return;
  if (record.lost) return crmRefuse(res, "OPPORTUNITY_LOST");
  // Once work has started or the deal is signed, the engagement owns the sale and the term (edited through it).
  const engagement = engagementForOpportunity(crmRecords, record.id);
  if (engagement && engagement.state !== "cancelled") return crmFail(res, 409, "ENGAGEMENT_EXISTS");
  if (CRM_OPPORTUNITY_LOCKED_FIELDS.some((field) => crmHas(b, field))) return crmFail(res, 400, "FIELD_NOT_EDITABLE");
  const present = CRM_OPPORTUNITY_EDITABLE_FIELDS.filter((field) => crmHas(b, field));
  if (!present.length) return crmFail(res, 400, "NO_CHANGES");
  const sale = validateSale({
    type: crmHas(b, "type") ? b.type : record.sale.type,
    basis: crmHas(b, "basis") ? b.basis : record.sale.basis,
    amount: crmHas(b, "amount") ? b.amount : record.sale.amount,
    currency: crmHas(b, "currency") ? b.currency : record.sale.currency,
  });
  if (!sale.ok) return crmRefuse(res, sale.code);
  if (crmHas(b, "source") && !CRM_SOURCE_KEYS.has(b.source)) return crmFail(res, 400, "FIELD_INVALID");
  if (crmHas(b, "term") && record.stage !== "won") return crmFail(res, 400, "TERM_NOT_EDITABLE");
  let term = record.term;
  if (record.stage === "won") {
    const checked = validateTerm(sale.value.type, crmHas(b, "term") ? b.term : record.term);
    if (!checked.ok) return crmRefuse(res, checked.code);
    term = checked.value;
  }
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const source = crmHas(b, "source") ? b.source : record.source;
  const changed = [
    ...["type", "basis", "amount", "currency"].filter((field) => sale.value[field] !== record.sale[field]),
    ...(source !== record.source ? ["source"] : []),
    ...(JSON.stringify(term) !== JSON.stringify(record.term) ? ["term"] : []),
  ];
  const saved = crmSaveOpportunity(req, record, { sale: sale.value, source, term }, `updated CRM opportunity #${record.id}`, { changed });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json({ opportunity: crmOpportunityPublic(record) });
});

// 7 · move the stage (Won takes the term)
app.post("/integrations/crm/opportunities/:id/stage", (req, res) => {
  const b = crmBody(req);
  const record = crmOpportunityAddressed(req, res, b);
  if (!record) return;
  const decision = decideStageMove({ stage: record.stage, lost: record.lost, to: b.to, type: record.sale.type,
    term: crmHas(b, "term") ? b.term : undefined });
  if (!decision.ok) return crmRefuse(res, decision.code);
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const now = new Date().toISOString();
  const next = { stage: decision.value.stage, term: decision.value.stage === "won" ? decision.value.term : record.term,
    history: [...record.history, { event: "moved", stage: decision.value.stage, at: now, byAccountId: Number(req.account.id) }] };
  const saved = crmSaveOpportunity(req, record, next, `moved CRM opportunity #${record.id} to ${decision.value.stage}`, { to: decision.value.stage });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json({ opportunity: crmOpportunityPublic(record) });
});

// 8 · lost, with a reason (and a note for Other). Round 2: a signed deal cannot be lost (Q19: the engagement
// lapses or is cancelled instead). Lost after Start work cancels the unsigned engagement in the same write, and
// needs crmFull: a pipeline-only account may not undo a full-CRM user's Start work.
app.post("/integrations/crm/opportunities/:id/lost", (req, res) => {
  const b = crmBody(req);
  const record = crmOpportunityAddressed(req, res, b);
  if (!record) return;
  if (record.lost) return crmRefuse(res, "OPPORTUNITY_LOST");
  const found = engagementForOpportunity(crmRecords, record.id);
  if (found && CRM_SIGNED_STATES.includes(found.state)) return crmFail(res, 409, "OPPORTUNITY_SIGNED");
  const eng = found && found.state === "provisional" ? found : null;
  if (eng && !accountCan(req.account, "crmFull")) return crmFail(res, 403, "CAPABILITY_DISABLED");
  // Round 4b (plan §2.11): Lost cancels the unsigned engagement in the same write, which would orphan a running
  // handover, or an Odoo project and a live delivery row it has already recorded.
  if (eng && (eng.handover?.state === "in_progress" || crmHandoverDelivered(eng.handover))) return crmFail(res, 409, "HANDOVER_PROJECT");
  if (!CRM_LOST_REASON_KEYS.has(b.reasonKey)) return crmFail(res, 400, "REASON_INVALID");
  let note = null;
  if (b.reasonKey === "other") {
    const checked = validateNote(b.note);
    if (!checked.ok) return crmFail(res, 400, checked.code);
    note = checked.value;
  } else if (crmHas(b, "note")) {
    // Present, so it must be a valid note; a blank one is not (contract §1.8 route 8).
    const checked = validateNote(b.note);
    if (!checked.ok) return crmFail(res, 400, "NOTE_INVALID");
    note = checked.value;
  }
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const now = new Date().toISOString();
  const actorId = Number(req.account.id);
  const next = { lost: { reasonKey: b.reasonKey, note, at: now, byAccountId: actorId },
    history: [...record.history, { event: "lost", stage: record.stage, at: now, byAccountId: actorId, reasonKey: b.reasonKey, note }] };
  if (!eng) {
    const saved = crmSaveOpportunity(req, record, next, `marked CRM opportunity #${record.id} lost`, { reasonKey: b.reasonKey });
    if (!saved) return crmFail(res, 500, "SAVE_FAILED");
    return res.json({ opportunity: crmOpportunityPublic(record) });
  }
  // Both records in ONE commit, each restored whole from its snapshot if the write or the audit fails.
  const priorOpportunity = structuredClone(record);
  const priorEngagement = structuredClone(eng);
  const saved = crmCommit(req, {
    apply: () => {
      Object.assign(record, next, { version: record.version + 1, updatedAt: now, updatedByAccountId: actorId });
      Object.assign(eng, { state: "cancelled", cancelled: { reasonKey: "opportunity_lost", at: now, byAccountId: actorId },
        version: eng.version + 1, updatedAt: now, updatedByAccountId: actorId });
    },
    restore: () => {
      for (const key of Object.keys(record)) delete record[key];
      Object.assign(record, priorOpportunity);
      for (const key of Object.keys(eng)) delete eng[key];
      Object.assign(eng, priorEngagement);
    },
    message: `marked CRM opportunity #${record.id} lost and cancelled its unsigned engagement #${eng.id}`,
    facts: { recordId: record.id, companyId: record.companyId, reasonKey: b.reasonKey, cancelledEngagementId: eng.id },
  });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json({ opportunity: crmOpportunityPublic(record) });
});

// 9 · reopen at the last stage, with a note (Q19)
app.post("/integrations/crm/opportunities/:id/reopen", (req, res) => {
  const b = crmBody(req);
  const record = crmOpportunityAddressed(req, res, b);
  if (!record) return;
  if (!record.lost) return crmRefuse(res, "OPPORTUNITY_NOT_LOST");
  const note = validateNote(b.note);
  if (!note.ok) return crmFail(res, 400, note.code);
  const client = crmClientById(record.clientId);
  if (!client || client.archived) return crmFail(res, 400, "CLIENT_ARCHIVED");
  const open = crmOpenOpportunityFor(record.clientId, record.templateId, record.id);
  if (open) return crmRefuse(res, "OPEN_OPPORTUNITY_EXISTS", { opportunityId: open.id });
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const now = new Date().toISOString();
  const next = { lost: null,
    history: [...record.history, { event: "reopened", stage: record.stage, at: now, byAccountId: Number(req.account.id), note: note.value }] };
  const saved = crmSaveOpportunity(req, record, next, `reopened CRM opportunity #${record.id}`);
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json({ opportunity: crmOpportunityPublic(record) });
});

// 10 · the Administrator's AED-to-EGP rate (a Settings act: the existing Settings rule applies)
app.put("/integrations/crm/exchange-rate", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (crmSettingsUnavailable) return crmFail(res, 503, "SETTINGS_UNAVAILABLE");
  const b = crmBody(req);
  if (!Number.isSafeInteger(b.version)) return crmFail(res, 400, "VERSION_REQUIRED");
  if (b.version !== crmSettings.version) return crmFail(res, 409, "VERSION_CONFLICT", { currentVersion: crmSettings.version });
  let exchangeRate = null;
  if (!(crmHas(b, "rate") && b.rate === null)) {
    const parsed = parseExchangeRate(b.rate);
    if (!parsed.ok) return crmFail(res, 400, "RATE_INVALID");
    const latest = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    if (!isCalendarDate(b.asOf) || b.asOf > latest) return crmFail(res, 400, "DATE_INVALID");
    exchangeRate = { rate: parsed.value.rate, scaled: parsed.value.scaled, asOf: b.asOf,
      updatedAt: new Date().toISOString(), updatedByAccountId: Number(req.account?.id) };
  }
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const prior = crmSettings;
  const saved = localMutationWithAudit(req, { storePath: CRM_SETTINGS_PATH, nextValue: () => crmSettings,
    apply: () => { crmSettings = { version: prior.version + 1, exchangeRate }; },
    restore: () => { crmSettings = prior; },
    category: "crm", message: exchangeRate ? "set the AED to EGP rate" : "cleared the AED to EGP rate",
    facts: { rate: exchangeRate ? exchangeRate.rate : null, asOf: exchangeRate ? exchangeRate.asOf : null } });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json({ available: true, version: crmSettings.version, exchangeRate: crmExchangeRatePublic() });
});

// 11 · a template's CRM fields (a Settings act). Touches `crm` on that one template and nothing else, so
// setting a family can never change a template's stages.
app.patch("/integrations/crm/services/:templateId", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  const t = crmTemplateById(String(req.params.templateId || ""));
  if (!t) return crmFail(res, 404, "NOT_FOUND");
  const b = crmBody(req);
  const hasFamily = crmHas(b, "family"); const hasType = crmHas(b, "suggestedType");
  if (!hasFamily && !hasType) return crmFail(res, 400, "NO_CHANGES");
  if (hasFamily && b.family !== null && !CRM_FAMILY_KEYS.has(b.family)) return crmFail(res, 400, "FIELD_INVALID");
  if (hasType && b.suggestedType !== null && !CRM_SALE_TYPE_KEYS.has(b.suggestedType)) return crmFail(res, 400, "FIELD_INVALID");
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const current = crmTemplateFields(t);
  const nextFields = { family: hasFamily ? b.family : current.family, suggestedType: hasType ? b.suggestedType : current.suggestedType };
  const hadCrm = Object.prototype.hasOwnProperty.call(t, "crm"); const priorCrm = t.crm;
  const saved = localMutationWithAudit(req, { storePath: SERVICE_TEMPLATES_PATH, nextValue: () => projectTemplates,
    apply: () => { t.crm = nextFields; },
    restore: () => { if (hadCrm) t.crm = priorCrm; else delete t.crm; },
    category: "service", message: `set CRM fields on service template ${t.id}`,
    facts: { templateId: t.id, family: nextFields.family, suggestedType: nextFields.suggestedType } });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json({ service: crmServicePublic(t) });
});

// G9 · the renewal settings, read (rounds 5-6; a Settings act: only the Settings screen reads them, so the
// Settings rule applies, and scoped staff are refused earlier by the staff read scope)
app.get("/integrations/crm/renewal-settings", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  res.json(crmRenewalSettingsPublic());
});

// 18 · the renewal settings, written (a Settings act). A PUT replaces all three values. The audit facts carry no
// recordId, so the sequence's ledger floor never counts this write. crm-settings.json is not touched.
app.put("/integrations/crm/renewal-settings", (req, res) => {
  if (settingsAdministratorOnly(req, res)) return;
  if (crmRenewalSettingsUnavailable) return crmFail(res, 503, "RENEWAL_SETTINGS_UNAVAILABLE");
  const b = crmBody(req);
  const current = renewalSettingsValues(crmRenewalSettings, crmRenewalSettingsUnavailable);
  const decision = decideRenewalSettingsPut(current, b);
  if (!decision.ok) return crmFail(res, decision.status, decision.code, decision.extra || {});
  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");
  const values = { feeFloorPercent: b.feeFloorPercent, suggestedUpliftPercent: b.suggestedUpliftPercent, defaultNoticeDays: b.defaultNoticeDays };
  const prior = crmRenewalSettings;
  const now = new Date().toISOString();
  const saved = localMutationWithAudit(req, { storePath: CRM_RENEWAL_SETTINGS_PATH, nextValue: () => crmRenewalSettings,
    apply: () => { crmRenewalSettings = { ...(prior || {}), ...values, version: (prior ? prior.version : 0) + 1, updatedAt: now, updatedByAccountId: Number(req.account?.id) }; },
    restore: () => { crmRenewalSettings = prior; },
    category: "crm", message: "set the CRM renewal settings",
    facts: { feeFloorPercent: values.feeFloorPercent, suggestedUpliftPercent: values.suggestedUpliftPercent, defaultNoticeDays: values.defaultNoticeDays } });
  if (!saved) return crmFail(res, 500, "SAVE_FAILED");
  res.json(crmRenewalSettingsPublic());
});

// ══ ROUNDS 2 AND 3 (plan r23 §2.4, §2.5): engagements, Start work, Sign, the handover queue, Workload ═══════
//
// The handler bodies live in server/crm-engagements.mjs, server/crm-handover.mjs and server/crm-handover-run.mjs;
// every route is registered HERE, literally, because the Settings guard census parses this file alone and must see
// every route the router holds. The modules reach the store, the company rule and Odoo only through this context:
// Odoo through the read-only crmOdoo wrapper (and the cached integration uid), and, for the round-4b handover only,
// through crmOdooWrite inside a CRM scope; never through a direct call. `accounts` is reassigned elsewhere, hence
// the getter; the records, the rollout and the switch are read the same way.
//
// Round 4b (plan §2.13; the names are frozen): the switch and the boot id, the write path and its scope, the write
// environment, and the shared creator's CRM delivery-row entry points (C1, C2, C4, C6, C7, C10, C11).
const CRM_ROUTE_CONTEXT = Object.freeze({ records: () => crmRecords, accounts: () => accounts,
  commit: crmCommit, allocateId: crmAllocateId, company: crmCompany, fail: crmFail, body: crmBody,
  has: crmHas, sessionNamed: crmSessionNamed, accountCan, rollout: () => CRM_ROLLOUT, pushNotification,
  opportunityAddressed: crmOpportunityAddressed, engagementAddressed: crmEngagementAddressed,
  opportunityPublic: crmOpportunityPublic, openOpportunityFor: crmOpenOpportunityFor,
  clientById: crmClientById, templateById: crmTemplateById, templateFields: crmTemplateFields,
  templateReady: crmTemplateReady, exchangeRatePublic: crmExchangeRatePublic,
  notifyNewOpportunities: crmNotifyNewOpportunities, odoo: crmOdoo, odooUid: () => getOdooUid(),
  handoverWritesOn: () => CRM_HANDOVER_ODOO_WRITES, bootId: () => CRM_BOOT_ID, newAttemptId: () => crypto.randomUUID(),
  odooWrite: crmOdooWrite, runHandoverScope: (scope, fn) => runInCrmOdooScope(scope, fn),
  writeEnvironmentProblem: odooWriteEnvironmentProblem, firmPartnerIds: crmFirmPartnerIds,
  deliveryTemplate: strictTemplateById, findDeliveryRow: crmDeliveryRowFor, existingDeliveryFor,
  allocateDeliveryId: allocateDeliveryEngagementId, insertDeliveryRow: insertCrmDeliveryRow,
  claimDeliveryRow, releaseDeliveryRow, adoptDeliveryProject: adoptCrmDeliveryProject,
  setDeliveryRowManager: setCrmDeliveryRowManager, activateDeliveryRow: activateCrmDeliveryRow,
  deliveryRowById,
  // Round 8: the retire's Administrator check (passed in, so the handler's own text names no admin predicate) and its
  // one write to engagements.json.
  isAdministrator: isExactAdministrator, retireDeliveryRow: retireCrmDeliveryRow,
  // Rounds 5-6 (plan r56 §2.9): the renewal settings' values (the defaults while absent or unavailable).
  renewalSettings: () => renewalSettingsValues(crmRenewalSettings, crmRenewalSettingsUnavailable) });
const crmEngagementRoutes = createCrmEngagementHandlers(CRM_ROUTE_CONTEXT);
// The background attempt (route 13, plan §2.7 A-D). Passed to the handover handlers, which start it only after the
// claim is committed and the 202 is sent.
const crmHandoverRunner = createCrmHandoverRunner(CRM_ROUTE_CONTEXT);
const crmHandoverRoutes = createCrmHandoverHandlers(CRM_ROUTE_CONTEXT, crmHandoverRunner);
app.post("/integrations/crm/opportunities/:id/start-work", crmEngagementRoutes.startWork);
app.post("/integrations/crm/opportunities/:id/sign", crmEngagementRoutes.sign);
app.get("/integrations/crm/engagements", crmEngagementRoutes.list);
app.patch("/integrations/crm/engagements/:id", crmEngagementRoutes.edit);
app.post("/integrations/crm/engagements/:id/complete", crmEngagementRoutes.complete);
app.post("/integrations/crm/engagements/:id/follow-up", crmEngagementRoutes.followUp);
app.get("/integrations/crm/handovers", crmHandoverRoutes.queue);
app.get("/integrations/crm/workload", crmHandoverRoutes.workload);
// Round 4b: route 13 (assign the PM and start the handover) and G10 (the read-only partner picker).
app.post("/integrations/crm/handovers/:id", crmHandoverRoutes.handover);
app.get("/integrations/crm/handovers/:id/partner-candidates", crmHandoverRoutes.partnerCandidates);
// Rounds 5-6 (plan r56 §2.3, §2.5): renewals (routes 14-17, local state only) and the Today and Reports reads (G5,
// G6). Each handler checks crmFull on its first line or through its declaration below.
app.post("/integrations/crm/engagements/:id/renewal/review", crmEngagementRoutes.review);
app.post("/integrations/crm/engagements/:id/renewal/propose", crmEngagementRoutes.propose);
app.post("/integrations/crm/engagements/:id/renewal/renew", crmEngagementRoutes.renew);
app.post("/integrations/crm/engagements/:id/lapse", crmEngagementRoutes.lapse);
const crmReportRoutes = createCrmReportHandlers(CRM_ROUTE_CONTEXT);
app.get("/integrations/crm/today", crmReportRoutes.today);
app.get("/integrations/crm/reports", crmReportRoutes.reports);
// Round 8: retire a CRM delivery row whose Odoo project no longer exists or is archived (the exact Administrator only,
// checked on the handler's first line; a read-only Odoo check, so it runs with the handover's Odoo writes off or on).
app.post("/integrations/crm/delivery-rows/:id/retire", crmHandoverRoutes.retireDeliveryRow);
// The retire's write, under the row's claim only: the row keeps its object (a reference held elsewhere sees the
// change) and takes the keys of `next`, crmRetireDeliveryRow's copy of it; no other row changes. The file and the audit
// entry land together or neither does (localMutationWithAudit), and on failure the row is restored whole.
function retireCrmDeliveryRow(req, id, claimToken, next, { message, facts } = {}) {
  const row = deliveryRowById(id);
  if (!row || !isCrmDeliveryRow(row) || !deliveryRowClaimHeld(row.id, claimToken)) return false;
  if (!next || typeof next !== "object" || Array.isArray(next) || next.id !== row.id || !isCrmDeliveryRow(next)) return false;
  const prior = structuredClone(row);
  const replacement = structuredClone(next);
  return localMutationWithAudit(req, { storePath: ENGAGEMENTS_PATH, nextValue: () => engagements,
    apply: () => { for (const key of Object.keys(row)) delete row[key]; Object.assign(row, replacement); },
    restore: () => { for (const key of Object.keys(row)) delete row[key]; Object.assign(row, prior); },
    category: "crm", message, facts });
}

// Keyed exactly as the router reports a route: `${METHOD} ${layer.route.path}`.
const ROUTE_AUTHORITY = routeAuthorityRegistry.define([
  ["POST /integrations/odoo/client-contacts", capabilityAuthority("manageClientContacts", CLIENT_CONTACTS_ERROR)],
  ["PUT /integrations/odoo/client-contacts/:id", capabilityAuthority("manageClientContacts", CLIENT_CONTACTS_ERROR)],
  ["DELETE /integrations/odoo/client-contacts/:id", capabilityAuthority("manageClientContacts", CLIENT_CONTACTS_ERROR)],
  ["PUT /integrations/odoo/users/:id/companies", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/tasks/:id/message", capabilityAuthority(["assignEmployees", "completeOwnTask", "viewPortal"])],
  ["POST /integrations/odoo/tasks/:id/attachment", capabilityAuthority(["assignEmployees", "completeOwnTask", "viewPortal"])],
  ["POST /integrations/odoo/named-templates", capabilityAuthority("createEngagement", "You do not have permission to change service templates.")],
  ["POST /integrations/odoo/notifications/read", ownershipAuthority(notificationTrayOwner)],
  ["POST /integrations/odoo/personal-tasks", ownershipAuthority(ownershipAllowed)],
  ["PATCH /integrations/odoo/personal-tasks/:id", ownershipAuthority(personalTaskOwner)],
  ["DELETE /integrations/odoo/personal-tasks/:id", ownershipAuthority(personalTaskOwner)],
  ["POST /integrations/odoo/support/tickets", ownershipAuthority(ownershipAllowed)],
  ["PATCH /integrations/odoo/support/tickets/:ticketId", capabilityAuthority("manageMembers", "You are not authorized to change this ticket.", supportTicketParticipant)],
  ["DELETE /integrations/odoo/support/tickets/:ticketId", capabilityAuthority("manageMembers", "You are not authorized to delete this ticket.", supportTicketParticipant)],
  ["PATCH /integrations/odoo/support/tickets/:ticketId/status", ownershipAuthority(supportTicketRecipient)],
  ["POST /integrations/odoo/support/tickets/:ticketId/messages", ownershipAuthority(supportTicketParticipant)],
  ["POST /integrations/odoo/support/tickets/:ticketId/attachments", ownershipAuthority(supportTicketParticipant)],
  ["POST /nexora-ai/chat", unbuiltAuthority()],
  ["PUT /integrations/odoo/named-templates/:id", capabilityAuthority("createEngagement", "You do not have permission to change service templates.")],
  ["DELETE /integrations/odoo/named-templates/:id", capabilityAuthority("createEngagement", "You do not have permission to change service templates.")],
  ["POST /integrations/odoo/services", capabilityAuthority(["createEngagement", "manageRoles"], SERVICE_TEMPLATE_ERROR)],
  ["PUT /integrations/odoo/services/:name", capabilityAuthority(["createEngagement", "manageRoles"], SERVICE_TEMPLATE_ERROR)],
  ["PATCH /integrations/odoo/services/:name/archive", capabilityAuthority(["createEngagement", "manageRoles"], SERVICE_TEMPLATE_ERROR)],
  ["DELETE /integrations/odoo/services/:name", capabilityAuthority(["createEngagement", "manageRoles"], SERVICE_TEMPLATE_ERROR)],
  ["PUT /integrations/odoo/email-config", capabilityAuthority("manageIntegrations")],
  ["POST /integrations/odoo/invites", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/invites/:token/complete", publicAuthority()],
  ["PUT /integrations/odoo/accounts/:id", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/accounts/:id/reset-password", capabilityAuthority("resetPassword", RESET_ERROR)],
  ["POST /integrations/odoo/accounts/:id/reset-password-link", capabilityAuthority("resetPassword", RESET_ERROR)],
  ["DELETE /integrations/odoo/accounts/:id", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/accounts/:id/invite-link", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/accounts/:id/status", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/admin/account-reconciliation", ownershipAuthority(reconciliationAuthority)],
  ["POST /integrations/odoo/signin", publicAuthority()],
  ["POST /integrations/odoo/signout", publicAuthority()],
  ["POST /integrations/odoo/password-reset/request", publicAuthority()],
  ["POST /integrations/odoo/password-reset/complete", publicAuthority()],
  ["POST /integrations/odoo/roles", capabilityAuthority("manageRoles", ROLE_REGISTRY_ERROR)],
  ["PUT /integrations/odoo/roles/:key", capabilityAuthority("manageRoles", ROLE_REGISTRY_ERROR)],
  ["DELETE /integrations/odoo/roles/:key", capabilityAuthority("manageRoles", ROLE_REGISTRY_ERROR)],
  ["PATCH /integrations/odoo/tasks/:id/assign", capabilityAuthority("assignEmployees")],
  ["PATCH /integrations/odoo/projects/:id/owner", capabilityAuthority("assignEmployees")],
  ["POST /integrations/odoo/tasks/:id/complete", capabilityAuthority(["approveTaskCompletion", "assignEmployees"])],
  ["POST /integrations/odoo/tasks/:id/submit-completion", capabilityAuthority(["assignEmployees", "completeOwnTask", "viewPortal"])],
  ["POST /integrations/odoo/tasks/:id/approve-completion", capabilityAuthority("approveTaskCompletion")],
  ["POST /integrations/odoo/tasks/:id/reject-completion", capabilityAuthority("approveTaskCompletion")],
  ["PATCH /integrations/odoo/tasks/:id", capabilityAuthority(["assignEmployees", "editTaskDeadline", "editTaskPriority"])],
  ["POST /integrations/odoo/tasks/:id/reopen", capabilityAuthority("approveTaskCompletion")],
  ["POST /integrations/odoo/attachments/:id/share", capabilityAuthority("assignEmployees")],
  ["DELETE /integrations/odoo/attachments/:id", capabilityAuthority("assignEmployees")],
  ["POST /integrations/odoo/portal/prepare", capabilityAuthority("manageMembers", MEMBER_MGMT_ERROR)],
  ["POST /integrations/odoo/notifications/scan-overdue", capabilityAuthority("runFirmWideJobs", SCAN_TRIGGER_ERROR)],
  ["DELETE /integrations/odoo/admin/test-artifacts", ownershipAuthority(cleanupAdministrator)],
  ["PUT /integrations/odoo/automations/:id", capabilityAuthority("runFirmWideJobs", SCAN_TRIGGER_ERROR)],
  ["POST /integrations/odoo/automations/run", capabilityAuthority("runFirmWideJobs", SCAN_TRIGGER_ERROR)],
  ["PATCH /integrations/odoo/tasks/:id/recurrence", ownershipAuthority(recurrenceTaskOwner)],
  ["PUT /integrations/odoo/engagements/:id", capabilityAuthority(["createEngagement", "assignEmployees"])],
  ["DELETE /integrations/odoo/engagements/:id", capabilityAuthority("createEngagement")],
  ["POST /integrations/odoo/engagements/:id/materialize", capabilityAuthority("createEngagement")],
  ["POST /integrations/odoo/milestones/:id/close", capabilityAuthority("createEngagement")],
  ["POST /integrations/odoo/milestones/:id/reopen", capabilityAuthority("createEngagement")],
  ["POST /integrations/odoo/closings/scan", capabilityAuthority("createEngagement")],
  ["POST /integrations/odoo/closing-signoffs", capabilityAuthority("signoffMonthlyClosing")],
  // New CRM, round 1a. One capability each; the refusal text is the vocabulary's.
  ["POST /integrations/crm/clients", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["PATCH /integrations/crm/clients/:id", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  // New CRM, round 1b.
  ["POST /integrations/crm/opportunities", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["PATCH /integrations/crm/opportunities/:id", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/opportunities/:id/stage", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/opportunities/:id/lost", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/opportunities/:id/reopen", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["PUT /integrations/crm/exchange-rate", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["PATCH /integrations/crm/services/:templateId", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  // New CRM, rounds 2 and 3. Start work and Sign also require crmFull, on the handler's first line.
  ["POST /integrations/crm/opportunities/:id/start-work", capabilityAuthority("crmStartWork", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/opportunities/:id/sign", capabilityAuthority("crmSign", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["PATCH /integrations/crm/engagements/:id", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/engagements/:id/complete", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/engagements/:id/follow-up", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  // New CRM, round 4b. The handover checks crmAssignPm again on the handler's first line.
  ["POST /integrations/crm/handovers/:id", capabilityAuthority("crmAssignPm", CRM_ERRORS.CAPABILITY_DISABLED)],
  // New CRM, rounds 5-6: the four renewal writes, and the renewal settings (a Settings act, as routes 10 and 11).
  ["POST /integrations/crm/engagements/:id/renewal/review", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/engagements/:id/renewal/propose", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/engagements/:id/renewal/renew", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["POST /integrations/crm/engagements/:id/lapse", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  ["PUT /integrations/crm/renewal-settings", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
  // New CRM, round 8: retire a stale delivery row. The handler also requires the exact Administrator.
  ["POST /integrations/crm/delivery-rows/:id/retire", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],
]);
console.log("[default-deny] writes: every request under the guarded prefixes whose method is not GET, HEAD or OPTIONS, from any caller but a firm-wide account, must reach the one registration of one of " + Object.keys(ROUTE_AUTHORITY).length + " declared route(s), or it is refused (SCOPE_FORBIDDEN_WRITE). HEAD gets the GET's read check.");

// Resolve a live request to the route pattern the ROUTER would match, by asking each layer rather than
// by re-deriving Express's path grammar.
function matchedRoutePattern(method, urlPath, req = null) {
  const router = app.router || app._router;
  const wanted = String(method || "").toLowerCase();
  for (const layer of router.stack) {
    if (!layer.route) continue;
    if (!layer.route.methods || !layer.route.methods[wanted]) continue;
    // layer.match() sets layer.params, which is what the router itself does on every request. This runs
    // synchronously before the router matches, on the same request, so it observes rather than interferes.
    let hit = false;
    try { hit = layer.match(urlPath); } catch { hit = false; }
    if (hit) {
      if (req) req.__routeAuthorityParams = { ...(layer.params || {}) };
      return `${method.toUpperCase()} ${layer.route.path}`;
    }
  }
  return null;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const routeAuthorityReport = { undeclaredHits: new Map(), byOutcome: Object.create(null) };
function noteRouteOutcome(o) {
  routeAuthorityReport.byOutcome[o] = (routeAuthorityReport.byOutcome[o] || 0) + 1;
}

// UID 1620 — the runtime census asks the module-private wrapper registry whether the handler bound to
// each live Express route was constructed from that route's exact policy object. It does not read or
// parse source, execute guards at startup, sample synthetic accounts, or trust copyable metadata.
// ── BOOT AUDIT: live wrapper census after every route is registered. ─────────────────────────────
// Reported POSITIVELY. Silence must never be readable as "nothing to report" — this project has twice
// shipped a check that was silent because it had gone blind, so the affirmative line always prints and
// carries its counts.
function auditRouteAuthority() {
  const router = app.router || app._router;
  const seen = new Set();
  const routeCounts = new Map();
  const routeLayers = new Map();
  for (const layer of router.stack) {
    if (!layer.route) continue;
    for (const m of Object.keys(layer.route.methods || {})) {
      const METHOD = m.toUpperCase();
      if (MUTATING_METHODS.has(METHOD)) {
        const key = `${METHOD} ${layer.route.path}`;
        seen.add(key);
        routeCounts.set(key, (routeCounts.get(key) || 0) + 1);
        if (!routeLayers.has(key)) routeLayers.set(key, []);
        routeLayers.get(key).push(...(layer.route.stack || []));
      }
    }
  }
  const duplicateRoutes = [...routeCounts].filter(([, count]) => count > 1).map(([key, count]) => ({ key, count }));
  const declaredKeys = Object.keys(ROUTE_AUTHORITY);
  const undeclared = [...seen].filter((k) => !ROUTE_AUTHORITY[k]);
  const stale = declaredKeys.filter((k) => !seen.has(k));
  const badClass = declaredKeys.filter((k) => !ROUTE_AUTHORITY_CLASSES.includes(ROUTE_AUTHORITY[k]?.authorityClass));
  let runtime;
  try {
    runtime = installAndMeasureRouteAuthority({
      registry: routeAuthorityRegistry,
      routeLayers,
      duplicateRoutes,
    });
  } catch {
    // A failed measurement must still leave the already-registered audit middleware able to return a
    // deterministic fail-closed response. Do not expose the exception or attempt a partial install.
    console.error("[route-authority] measurement unavailable; code=ROUTE_AUTHORITY_CLASS_MEASUREMENT_FAILED");
    const allRouteKeys = Object.freeze([...seen]);
    runtime = Object.freeze({
      available: false,
      code: "ROUTE_AUTHORITY_CLASS_MEASUREMENT_FAILED",
      globalFailure: true,
      classByRoute: Object.freeze(Object.create(null)),
      measuredKeys: Object.freeze([]),
      completeness: Object.freeze({ routeWithoutDeclaration: Object.freeze([]), declarationWithoutRoute: Object.freeze([]),
        routeWithoutMeasurement: allRouteKeys, measurementWithoutRoute: Object.freeze([]),
        declarationWithoutInstalledBoundary: Object.freeze([]), installedBoundaryWithoutDeclaration: Object.freeze([]) }),
      incompleteKeys: allRouteKeys,
      disagreements: Object.freeze([]), disagreementKeys: Object.freeze([]),
      duplicateDeclarations: Object.freeze([]), duplicateDeclarationKeys: Object.freeze([]),
      invalidDeclarations: Object.freeze([]), invalidDeclarationKeys: Object.freeze([]),
      duplicateRoutes: Object.freeze(duplicateRoutes), duplicateRouteKeys: Object.freeze(duplicateRoutes.map((row) => row.key)),
      sourceOnly: Object.freeze([]), routerOnly: Object.freeze([]), unbuiltViolations: Object.freeze([]),
    });
  }
  const tally = ROUTE_AUTHORITY_CLASSES
    .map((c) => `${c}=${declaredKeys.filter((k) => ROUTE_AUTHORITY[k]?.authorityClass === c).length}`).join(" ");
  console.log(`[route-authority] mode=${ROUTE_AUTHORITY_MODE} — ${seen.size} mutating route(s) on the router; `
    + `declared ${declaredKeys.length} (${tally}); undeclared ${undeclared.length}; stale ${stale.length}; `
    + `duplicates ${duplicateRoutes.length + runtime.duplicateDeclarations.length}; class disagreements ${runtime.disagreements.length}; `
    + `measurement=${runtime.available ? "ready" : "failed"}`);
  // Named individually: a count alone is not actionable, and "3 undeclared" is exactly the shape of a
  // number people stop reading.
  for (const k of undeclared) console.warn(`[route-authority] WOULD REFUSE (undeclared): ${k}`);
  // The other direction — a declaration for a route that no longer exists. Harmless to serving, and a
  // sign the table has drifted from the router, which is the one thing it must not do.
  for (const k of stale) console.warn(`[route-authority] STALE declaration (no such route): ${k}`);
  for (const k of badClass) {
    console.error(`[route-authority] INVALID class ${JSON.stringify(ROUTE_AUTHORITY[k]?.authorityClass)} for ${k} — `
      + `not one of ${ROUTE_AUTHORITY_CLASSES.join("/")}`);
  }
  for (const row of runtime.duplicateDeclarations) console.error(`[route-authority] DUPLICATE declaration: ${row.key}`);
  for (const row of runtime.invalidDeclarations) {
    console.error(`[route-authority] INVALID declaration: ${row.key || "unknown"}; reason=${row.reason}`);
  }
  for (const row of duplicateRoutes) console.error(`[route-authority] DUPLICATE route registration: ${row.key}`);
  for (const row of runtime.disagreements) {
    console.error(`[route-authority] CLASS MISMATCH: ${row.route}; expected=${ROUTE_AUTHORITY[row.route]?.authorityClass || "none"}; `
      + `measured=${runtime.classByRoute[row.route] || "none"}; reason=${row.reason || "private-policy-identity"}`);
  }
  for (const row of runtime.unbuiltViolations) console.error(`[route-authority] UNBUILT CLASS INVALID: ${row.route}; reason=${row.reason}`);
  for (const key of runtime.routerOnly) console.error(`[route-authority] CLASS MEASUREMENT MISSED ROUTE: ${key}`);
  return Object.freeze({ total: seen.size, declared: declaredKeys.length, undeclared, stale, badClass, runtime });
}

// ── REQUEST AUDIT: the live half, and INERT BY CONSTRUCTION in report mode ────────────────────────
// In `report` mode this handler never calls res.status, never ends the response, and always calls
// next(). The only thing it does on the way out is READ a status that was already sent. `enforce` is the
// single branch that refuses. Any incomplete or inconsistent boot measurement makes every mutating
// request fail closed before the installed route boundary or business handler can run.
// A FUNCTION DECLARATION, and registered near the top of the file rather than here. The first version
// called app.use() at this point -- AFTER every route -- so it never ran: middleware registered after a
// matching route is dead code, because the route has already ended the response. The boot audit above
// worked (it is a direct call), which is exactly the shape that makes this easy to miss: the static half
// reported correctly while the live half observed nothing and enforce mode refused nothing.
//
// Declaration hoisting is what lets the registration sit early while the table stays here beside the
// route list it describes. The consts it reads are initialised by the time any request arrives.
function routeAuthorityAudit(req, res, next) {
  if (ROUTE_AUTHORITY_MODE === "off") return next();
  if (!MUTATING_METHODS.has(req.method)) return next();
  const pattern = matchedRoutePattern(req.method, req.path, req);
  const declared = pattern ? ROUTE_AUTHORITY[pattern] : undefined;
  if (pattern && !declared) {
    const n = (routeAuthorityReport.undeclaredHits.get(pattern) || 0) + 1;
    routeAuthorityReport.undeclaredHits.set(pattern, n);
    if (ROUTE_AUTHORITY_MODE === "enforce") {
      noteRouteOutcome("refused-class-mismatch");
      console.warn(`[route-authority] REFUSED (missing declaration): ${pattern}; code=ROUTE_AUTHORITY_CLASS_MISMATCH`);
      res.__r30RefusalCode = "ROUTE_AUTHORITY_CLASS_MISMATCH";
      res.status(403).json({ error: "This endpoint's authorization configuration is unavailable.", code: "ROUTE_AUTHORITY_CLASS_MISMATCH" });
      return;
    }
    console.warn(`[route-authority] WOULD REFUSE (undeclared, hit ${n}): ${pattern}`);
  }
  const runtime = routeAuthorityState.runtime;
  const classMismatch = Boolean(pattern && declared && (
    runtime.globalFailure
    || runtime.disagreementKeys.includes(pattern)
    || runtime.duplicateDeclarationKeys.includes(pattern)
    || runtime.duplicateRouteKeys.includes(pattern)
    || runtime.incompleteKeys.includes(pattern)
    || runtime.invalidDeclarationKeys.includes(pattern)
    || runtime.routerOnly.includes(pattern)
  ));
  if (classMismatch) {
    if (ROUTE_AUTHORITY_MODE === "enforce") {
      noteRouteOutcome("refused-class-mismatch");
      console.warn(`[route-authority] REFUSED (class mismatch): ${pattern}; code=ROUTE_AUTHORITY_CLASS_MISMATCH`);
      res.__r30RefusalCode = "ROUTE_AUTHORITY_CLASS_MISMATCH";
      res.status(403).json({ error: "This endpoint's authorization configuration is unavailable.", code: "ROUTE_AUTHORITY_CLASS_MISMATCH" });
      return;
    }
    console.warn(`[route-authority] WOULD REFUSE (class mismatch): ${pattern}`);
  }
  // Classified on the way OUT, so the report separates an authority refusal from an environment one.
  // A 403 two mechanisms can produce verifies neither; UID 1606b's `code` is what makes this possible.
  res.on("finish", () => {
    let outcome;
    if (!pattern) outcome = "no-route";
    else if (!declared) outcome = "undeclared";
    else if (classMismatch) outcome = "class-mismatch";
    else if (declared.authorityClass === "public") outcome = "public-by-design";
    else if (res.statusCode === 403) {
      outcome = ENVIRONMENT_REFUSAL_CODES.includes(res.__r30RefusalCode)
        ? "refused-environment" : "refused-authority";
    } else outcome = `allowed-${declared.authorityClass}`;
    noteRouteOutcome(outcome);
  });
  next();
}

const routeAuthorityState = auditRouteAuthority();

// DEFAULT-DENY — the startup flag for the write backstop's refusals-by-construction. The decision is made
// per request (landsOnDeclaredWrite); this only makes the cases where it will refuse a registration that
// LOOKS like it serves a write visible before anyone hits one: a route.all(), an array or RegExp path,
// a key registered more than once, and an undeclared write under a verb the route-authority census does not
// count (anything but POST, PUT, PATCH and DELETE). Printed POSITIVELY, with its count, so silence cannot mean blindness.
// Like every walk it sees only top-level route layers — the forms it cannot see are refused per request
// anyway, and a DECLARED route it cannot see is named by the census as STALE.
(function reportUnpassableWriteRegistrations() {
  const router = app.router || app._router;
  const flagged = [];
  const perKey = new Map();
  for (const layer of router.stack) {
    const route = layer.route;
    if (!route) continue;
    const shown = typeof route.path === "string" ? route.path : String(route.path);
    if (route.methods._all) { flagged.push(`ALL ${shown} (route.all(): answers every method, declares none)`); continue; }
    const writes = Object.keys(route.methods).map((m) => m.toUpperCase()).filter((m) => isWriteMethod(m));
    if (!writes.length) continue;
    // A write under a verb OUTSIDE the four the route-authority census counts (MUTATING_METHODS) is invisible
    // to that census entirely — it prints neither "undeclared" nor anything else — so this line names it.
    const unseen = writes.filter((m) => !MUTATING_METHODS.has(m));
    if (typeof route.path !== "string") {
      for (const m of writes.filter((m) => MUTATING_METHODS.has(m))) flagged.push(`${m} ${shown} (array or RegExp path: no declared key can name it)`);
      if (unseen.length) flagged.push(`${shown} (array or RegExp path, under ${unseen.length} write verb(s) the route-authority census does not see: ${unseen.join(" ")})`);
      continue;
    }
    for (const m of writes) perKey.set(`${m} ${route.path}`, (perKey.get(`${m} ${route.path}`) || 0) + 1);
    const unseenUndeclared = unseen.filter((m) => !Object.prototype.hasOwnProperty.call(ROUTE_AUTHORITY, `${m} ${route.path}`));
    if (unseenUndeclared.length) flagged.push(`${route.path} (${unseenUndeclared.length} undeclared write verb(s) the route-authority census does not see: ${unseenUndeclared.join(" ")})`);
  }
  for (const [key, count] of perKey) if (count > 1) flagged.push(`${key} (registered ${count} times: refused to every non-firm-wide caller)`);
  console.log(`[default-deny] boot: ${flagged.length} write registration(s) no non-firm-wide write can pass${flagged.length ? ": " + flagged.join("; ") : ""}.`);
})();

// ══ 1865 — THE LAST-RESORT ERROR HANDLER, REGISTERED AFTER EVERY ROUTE ════════════════════════════════════════
// Express hands an error only to an error handler registered AFTER the layer that raised it, so this must be the last
// registration in the file (the handler and its reasons are above, at lastResortErrorHandler). The line it prints
// says how many layers follow it; docs/t2-1865-error-handler-last-matrix.mjs fails if any registration is added
// after this one. Every registration in this file is synchronous (no top-level await), so no request is served
// before this line has run.
if (LEAK_DISABLED !== "handler") app.use(lastResortErrorHandler);
{
  const stack = (app.router || app._router).stack;
  const at = stack.findIndex((layer) => layer.handle === lastResortErrorHandler);
  console.log(`[error-handler] last-resort handler ${at < 0 ? "not registered" : `is layer ${at + 1} of ${stack.length}: ${stack.length - at - 1} layer(s) after it`}`);
}

// Module-only evidence surface for the independent matrices. Nothing is exposed over HTTP, and these
// immutable summaries carry no policy brand or authorization function.
export { ROUTE_AUTHORITY, routeAuthorityState };
