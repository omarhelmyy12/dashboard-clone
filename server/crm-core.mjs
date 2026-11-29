// NEW CRM, rounds 1a to 6 — pure logic only. No Express, no file system, no network: everything here is a
// function of its arguments, so the test matrix imports THIS file rather than re-implementing the rules
// (standing rule: a harness imports the shipped function).

import { CRM_STAGES, CRM_FAMILIES, CRM_SALE_TYPES, CRM_SOURCES, CRM_LOST_REASONS, CRM_CURRENCIES,
  CRM_ENGAGEMENT_STATE_LABELS, CRM_HANDOVER_STATE_LABELS, CRM_LAPSE_REASONS } from "../shared/crm-vocabulary.mjs";
import { CRM_POSITION_KEYS, sameCompany } from "../shared/company-role-model.mjs";

// Every CRM capability (the pipeline, the full CRM, Start work, Sign and the handover queue): the gate lets
// a holder of ANY of them in, and the rollout hides ALL of them from staff until the operator releases the CRM.
export const CRM_CAPABILITY_KEYS = CRM_POSITION_KEYS;
// Client Handler eligibility (Q10) stays on the pipeline and the full CRM: a handover-only account is not a
// Client Handler.
export const CRM_HANDLER_KEYS = Object.freeze(["crmPipeline", "crmFull"]);
export const CRM_NAME_MAX = 160;
export const CRM_QUERY_MIN = 2;
// The store writer cuts every string field longer than RECORD_FIELD_MAX (server/index.js). A name key longer than
// that was stored cut; the loader then re-derived it, found a mismatch and switched the whole CRM off at the next
// restart (audit 02c55d6 §3; contract §12.1.1). The server refuses to boot if the two constants differ.
export const CRM_KEY_MAX = 512;

const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const codePoints = (value) => [...String(value)].length;

// ── Client name key (contract 1.7; operator answer Q13) ───────────────────────────────────────────
// Case, spacing, punctuation and trailing legal suffixes are ignored. Arabic and Latin spellings are NOT
// matched to each other: there is no transliteration step, by decision.
const LEGAL_SUFFIXES = new Set(["llc", "ltd", "limited", "inc", "plc", "sae", "co", "company", "corp",
  "corporation", "fze", "fzco", "fzllc", "jsc", "llp"]);

// ── Arabic spelling variants (audit 02c55d6 §5.4; contract §12.1.2) ───────────────────────────────
// The usual Arabic search normalisations, written as code points. Hamza on waw or yeh and the standalone hamza
// are kept.
const ARABIC_FOLD = new Map([
  [0x0622, 0x0627], [0x0623, 0x0627], [0x0625, 0x0627], [0x0671, 0x0627], // alef: madda, hamza above/below, wasla
  [0x0649, 0x064A],                                                       // alef maqsura -> yeh
  [0x0629, 0x0647],                                                       // teh marbuta -> heh
  [0x06A9, 0x0643], [0x06CC, 0x064A],                                     // Persian keheh -> kaf, Farsi yeh -> yeh
  ...Array.from({ length: 10 }, (_, d) => [0x06F0 + d, 0x0660 + d]),      // Persian digits -> Arabic-Indic digits
]);
const TATWEEL = 0x0640;
const MARK = /\p{Mn}/u;
// NFKC, then combining marks (Arabic harakat, the superscript alef, Quranic marks) and tatweel removed. Marks used
// to become spaces and split a word; NFKC has already composed a Latin accent into its letter.
function unmarked(name) {
  let out = "";
  for (const ch of String(name ?? "").normalize("NFKC")) if (!MARK.test(ch) && ch.codePointAt(0) !== TATWEEL) out += ch;
  return out;
}
function foldArabic(s) {
  let out = "";
  for (const ch of s) { const to = ARABIC_FOLD.get(ch.codePointAt(0)); out += to === undefined ? ch : String.fromCodePoint(to); }
  return out;
}
export function normalizeClientName(name) {
  return keyFrom(foldArabic(unmarked(name)));
}
// The name as typed, for the Odoo `ilike` search: marks and tatweel removed, NO letter folded. Odoo compares letters
// as they are stored, so a folded token would stop a hamza spelling from finding the same spelling there
// (contract §12.1.2).
export function normalizeClientNameAsTyped(name) {
  return keyFrom(unmarked(name));
}
function keyFrom(text) {
  let s = text.toLowerCase();
  s = s.replace(/&/g, " and ");
  s = s.replace(/[.'’`]/g, "");
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ");
  s = s.replace(/\s+/g, " ").trim();
  const before = s;
  const tokens = s ? s.split(" ") : [];
  for (;;) {
    const n = tokens.length;
    if (n >= 2 && tokens[n - 2] === "fz" && tokens[n - 1] === "llc") { tokens.splice(n - 2, 2); continue; }
    if (n >= 1 && LEGAL_SUFFIXES.has(tokens[n - 1])) { tokens.pop(); continue; }
    break;
  }
  const key = tokens.join(" ");
  return key || before;
}

function editDistance(a, b) {
  const x = [...a]; const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

// A key's SCRIPT: the set of writing systems its letters and digits belong to. Two keys whose scripts differ
// are never similar (operator, 22 Sep, after the audit's F2): the earlier guard fired only for a purely Arabic
// key against a purely Latin one, so "ن" against "1" fell through to edit distance and was "near", as was any
// third script.
//   · A digit that belongs to a script counts as that script: Arabic-Indic "٥" is Script=Arabic, so "٥"
//     against "5" differ (the auditor's probe caught the first version of this fix missing that).
//   · An ASCII digit is Script=Common, shared by every script, so it is neutral beside letters ("Delta Mills"
//     and "Delta Mills 2" are both Latin) and counts as its own script, "digits", only when a key has nothing
//     else.
const SCRIPTS = ["Arabic", "Latin", "Cyrillic", "Greek", "Hebrew", "Armenian", "Georgian", "Devanagari", "Thai",
  "Han", "Hiragana", "Katakana", "Hangul", "Ethiopic"].map((name) => [name, new RegExp(`\\p{Script=${name}}`, "u")]);
function scriptOf(key) {
  const found = new Set();
  let commonDigit = false;
  for (const ch of key) {
    const letter = /\p{L}/u.test(ch);
    if (!letter && !/\p{N}/u.test(ch)) continue;
    const hit = SCRIPTS.find(([, re]) => re.test(ch));
    if (hit) found.add(hit[0]);
    else if (letter) found.add("other");
    else commonDigit = true;
  }
  if (!found.size) return commonDigit ? "digits" : "none";
  return [...found].sort().join("+");
}
function crossScript(a, b) {
  return scriptOf(a) !== scriptOf(b);
}

// "exact" when the keys are equal; "near" when they differ but look like the same client; otherwise null.
export function classifyClientMatch(keyA, keyB) {
  const a = String(keyA ?? ""); const b = String(keyB ?? "");
  if (!a || !b) return null;
  if (a === b) return "exact";
  // Names in different scripts, digits included, are never similar, with no exception (contract 1.7, Q13; audit
  // F2; the operator's answer to Q98: letters that look alike across alphabets are not an exception).
  if (crossScript(a, b)) return null;
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return "near";
  const longest = Math.max(codePoints(a), codePoints(b));
  if (editDistance(a, b) <= (longest <= 12 ? 1 : 2)) return "near";
  const ta = new Set(a.split(" ")); const tb = new Set(b.split(" "));
  const [small, large] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  if (small.size >= 2 && [...small].every((t) => large.has(t))) return "near";
  return null;
}

// The token an Odoo `name ilike` search is narrowed by: the longest token of the key, 3+ characters.
export function odooSearchToken(key) {
  const tokens = String(key ?? "").split(" ").filter((t) => codePoints(t) >= 3);
  return tokens.sort((p, q) => codePoints(q) - codePoints(p))[0] || null;
}

// ── Input validation ───────────────────────────────────────────────────────────────────────────────
// A valid name also returns its key, so a route stores exactly the key that was checked.
export function validateClientName(raw) {
  if (typeof raw !== "string") return { ok: false, code: "NAME_INVALID" };
  const value = raw.trim();
  if (!value || codePoints(value) > CRM_NAME_MAX || CONTROL.test(value)) return { ok: false, code: "NAME_INVALID" };
  const key = normalizeClientName(value);
  // No letter or digit: the key is empty and could never match anything (the audit's "!!!" posted twice).
  if (!key) return { ok: false, code: "NAME_INVALID" };
  // The key must fit the store's field bound whole (contract §12.1.1).
  if (codePoints(key) > CRM_KEY_MAX) return { ok: false, code: "NAME_KEY_TOO_LONG" };
  return { ok: true, value, key };
}

export function validateSearchQuery(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  const n = codePoints(value);
  if (n < CRM_QUERY_MIN || n > CRM_NAME_MAX || CONTROL.test(value)) return { ok: false };
  return { ok: true, value };
}

const positiveId = (v) => Number.isSafeInteger(v) && v > 0;
const isoString = (v) => typeof v === "string" && Number.isFinite(Date.parse(v));

// Contract 1.2 (round 1a) and 1.3 (round 1b), and plan §2.2 (rounds 2-3): a store that fails this is backed up
// and the CRM is switched off; it is never rewritten.
export function validateCrmRecords(value, highWater = null) {
  if (!Array.isArray(value)) return { ok: false, reason: "the file does not hold a JSON array" };
  const ids = new Set();
  const clientCompany = new Map();
  const opportunities = [];
  const engagements = [];
  for (let i = 0; i < value.length; i++) {
    const r = value[i];
    const where = `record at position ${i}`;
    if (!r || typeof r !== "object" || Array.isArray(r)) return { ok: false, reason: `${where} is not an object` };
    // A kind this build does not know (a later round's) is KEPT as it is, with only its id checked: ids are one
    // space across kinds. Refusing it would switch the CRM off when a later round is rolled back to this one.
    if (typeof r.kind !== "string" || !r.kind.trim()) return { ok: false, reason: `${where} has no kind` };
    if (!positiveId(r.id)) return { ok: false, reason: `${where} has an invalid id` };
    if (ids.has(r.id)) return { ok: false, reason: `id ${r.id} appears twice` };
    ids.add(r.id);
    if (highWater !== null && r.id > highWater) return { ok: false, reason: `record ${r.id} is above the high-water mark ${highWater}` };
    if (r.kind === "opportunity") {
      const bad = opportunityShapeProblem(r);
      if (bad) return { ok: false, reason: `opportunity ${r.id} ${bad}` };
      opportunities.push(r);
      continue;
    }
    if (r.kind === "engagement") {
      const bad = engagementShapeProblem(r);
      if (bad) return { ok: false, reason: `engagement ${r.id} ${bad}` };
      engagements.push(r);
      continue;
    }
    if (r.kind !== "client") continue;
    if (!positiveId(r.companyId) || !positiveId(r.clientHandlerAccountId)
      || !positiveId(r.createdByAccountId) || !positiveId(r.updatedByAccountId)) return { ok: false, reason: `record ${r.id} has an invalid id field` };
    if (!validateClientName(r.name).ok || r.name !== r.name.trim()) return { ok: false, reason: `record ${r.id} has an invalid name` };
    if (typeof r.nameKey !== "string" || r.nameKey !== normalizeClientName(r.name)) return { ok: false, reason: `record ${r.id} has a stale name key` };
    if (typeof r.dubai !== "boolean" || typeof r.archived !== "boolean") return { ok: false, reason: `record ${r.id} has an invalid flag` };
    if (!(r.odooPartnerId === null || positiveId(r.odooPartnerId))) return { ok: false, reason: `record ${r.id} has an invalid Odoo partner id` };
    if (!Number.isSafeInteger(r.version) || r.version < 1) return { ok: false, reason: `record ${r.id} has an invalid version` };
    if (!isoString(r.createdAt) || !isoString(r.updatedAt)) return { ok: false, reason: `record ${r.id} has an invalid timestamp` };
    clientCompany.set(r.id, r.companyId);
  }
  // Cross-record: an opportunity's client is a client record in the SAME company. A hand-edited file that
  // links a client in the other company is malformed, never served.
  for (const o of opportunities) {
    if (clientCompany.get(o.clientId) !== o.companyId) return { ok: false, reason: `opportunity ${o.id} names no client ${o.clientId} in company ${o.companyId}` };
  }
  // Cross-record, engagements: references only. NO state-agreement rule (for example "an active engagement's
  // opportunity is won and not lost"): a store written by a later round may hold combinations this build never
  // writes, and such a rule would switch the CRM off when that round is rolled back to this one (plan §2.2).
  const opportunityById = new Map(opportunities.map((o) => [o.id, o]));
  const liveOpportunities = new Set();
  for (const e of engagements) {
    if (clientCompany.get(e.clientId) !== e.companyId) return { ok: false, reason: `engagement ${e.id} names no client ${e.clientId} in company ${e.companyId}` };
    if (e.opportunityId === null || e.opportunityId === undefined) continue;
    const o = opportunityById.get(e.opportunityId);
    if (!o || o.companyId !== e.companyId || o.clientId !== e.clientId || o.templateId !== e.templateId) {
      return { ok: false, reason: `engagement ${e.id} does not match opportunity ${e.opportunityId} (company, client and service)` };
    }
    if (e.state === "cancelled") continue;
    if (liveOpportunities.has(e.opportunityId)) return { ok: false, reason: `opportunity ${e.opportunityId} has two engagements that are not cancelled` };
    liveOpportunities.add(e.opportunityId);
  }
  return { ok: true };
}

// ── Round 1b: keys, notes, sales, terms, stages ────────────────────────────────────────────────────
const keysOf = (items) => new Set(items.map((item) => item.key));
export const CRM_STAGE_KEYS = Object.freeze(CRM_STAGES.map((item) => item.key));
const STAGE_KEYS = keysOf(CRM_STAGES);
export const CRM_FAMILY_KEYS = keysOf(CRM_FAMILIES);
const TYPE_KEYS = keysOf(CRM_SALE_TYPES);
export const CRM_SOURCE_KEYS = keysOf(CRM_SOURCES);
export const CRM_LOST_REASON_KEYS = keysOf(CRM_LOST_REASONS);
// Rounds 5 and 6: route 17's reasons. Checked by decideLapse only, never by the loader (a stored reason outside this
// list still loads, so a later round may add one without a rollback refusing the store).
export const CRM_LAPSE_REASON_KEYS = keysOf(CRM_LAPSE_REASONS);
const CURRENCY_KEYS = keysOf(CRM_CURRENCIES);
// Which basis goes with which sale type (Q17: volume tiered and by milestone are left out of round 1b).
export const CRM_BASES_BY_TYPE = Object.freeze({
  recurring: Object.freeze(["per_year", "per_month", "per_quarter"]),
  one_time: Object.freeze(["total"]),
});
export const CRM_AMOUNT_MAX = 10_000_000_000;
export const CRM_NOTE_MAX = 512;
export const CRM_SERVICES_MAX = 20;
const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const hasExactKeys = (v, keys) => isPlainObject(v) && Object.keys(v).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(v, k));

// Contract 1.7. Missing (undefined) or blank → NOTE_REQUIRED; anything else that is not 1-512 code points on
// one line → NOTE_INVALID. Refused, never truncated (Q36).
export function validateNote(raw) {
  if (raw === undefined) return { ok: false, code: "NOTE_REQUIRED" };
  if (typeof raw !== "string") return { ok: false, code: "NOTE_INVALID" };
  const value = raw.trim();
  if (!value) return { ok: false, code: "NOTE_REQUIRED" };
  if (codePoints(value) > CRM_NOTE_MAX || CONTROL.test(value)) return { ok: false, code: "NOTE_INVALID" };
  return { ok: true, value };
}
const validStoredNote = (v) => typeof v === "string" && validateNote(v).ok && v === v.trim();

// Contract 1.8, "Terms". Recurring: { start: "YYYY-MM", months 1-120 }. One-time: { end: "YYYY-MM-DD" }.
function realDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= last;
}
export function isCalendarDate(value) { return typeof value === "string" && realDate(value); }
export function validateTerm(type, term) {
  if (type === "recurring" && hasExactKeys(term, ["start", "months"])) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(typeof term.start === "string" ? term.start : "");
    const year = m ? Number(m[1]) : 0;
    if (m && year >= 2000 && year <= 2100 && Number.isSafeInteger(term.months) && term.months >= 1 && term.months <= 120) {
      return { ok: true, value: { start: term.start, months: term.months } };
    }
  }
  if (type === "one_time" && hasExactKeys(term, ["end"]) && isCalendarDate(term.end)) {
    return { ok: true, value: { end: term.end } };
  }
  return { ok: false, code: "TERM_INVALID" };
}

// Checked in the contract's order: type and basis, then amount, then currency.
export function validateSale({ type, basis, amount, currency } = {}) {
  if (!TYPE_KEYS.has(type) || !CRM_BASES_BY_TYPE[type].includes(basis)) return { ok: false, code: "SALE_INVALID" };
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > CRM_AMOUNT_MAX) return { ok: false, code: "AMOUNT_INVALID" };
  if (!CURRENCY_KEYS.has(currency)) return { ok: false, code: "SALE_INVALID" };
  return { ok: true, value: { type, basis, amount, currency } };
}

// Route 7's decision after the version check. `term` is undefined when the body has no `term` key.
export function decideStageMove({ stage, lost, to, type, term }) {
  if (lost) return { ok: false, code: "OPPORTUNITY_LOST" };
  if (!STAGE_KEYS.has(to)) return { ok: false, code: "STAGE_INVALID" };
  if (to === stage) return { ok: false, code: "STAGE_UNCHANGED" };
  if (stage === "won") return { ok: false, code: "STAGE_LOCKED" };
  if (to === "won") {
    const checked = validateTerm(type, term);
    if (!checked.ok) return checked;
    return { ok: true, value: { stage: to, term: checked.value } };
  }
  if (term !== undefined) return { ok: false, code: "FIELD_INVALID" };
  return { ok: true, value: { stage: to, term: null } };
}

// Whole days since the stage was last set (created, moved or reopened), against `nowMs`.
const STAGE_SETTING_EVENTS = new Set(["created", "moved", "reopened"]);
export function daysInStage(history, nowMs) {
  const entries = Array.isArray(history) ? history : [];
  for (let i = entries.length - 1; i >= 0; i--) {
    if (!STAGE_SETTING_EVENTS.has(entries[i]?.event)) continue;
    const at = Date.parse(entries[i].at);
    if (!Number.isFinite(at)) return 0;
    return Math.max(0, Math.floor((Number(nowMs) - at) / 86_400_000));
  }
  return 0;
}
export const CRM_STALL_DAYS = 14;

// ── Round 1b: the stored opportunity shape (contract 1.3) ──────────────────────────────────────────
const HISTORY_EVENTS = new Set(["created", "moved", "lost", "reopened"]);
function historyEntryProblem(e, index) {
  if (!isPlainObject(e)) return "is not an object";
  if (!HISTORY_EVENTS.has(e.event)) return "has an unknown event";
  if (index === 0 && e.event !== "created") return "does not start with created";
  if (index > 0 && e.event === "created") return "has a second created entry";
  if (!STAGE_KEYS.has(e.stage) || !isoString(e.at) || !positiveId(e.byAccountId)) return "has an invalid stage, time or actor";
  const base = ["event", "stage", "at", "byAccountId"];
  if (e.event === "lost") {
    if (!hasExactKeys(e, [...base, "reasonKey", "note"])) return "has the wrong fields";
    if (!CRM_LOST_REASON_KEYS.has(e.reasonKey)) return "has an unknown reason";
    if (!(e.note === null || validStoredNote(e.note)) || (e.reasonKey === "other" && e.note === null)) return "has an invalid note";
    return null;
  }
  if (e.event === "reopened") {
    if (!hasExactKeys(e, [...base, "note"])) return "has the wrong fields";
    if (!validStoredNote(e.note)) return "has an invalid note";
    return null;
  }
  return hasExactKeys(e, base) ? null : "has the wrong fields";
}
function opportunityShapeProblem(r) {
  for (const f of ["companyId", "clientId", "batchId", "createdByAccountId", "updatedByAccountId"]) {
    if (!positiveId(r[f])) return `has an invalid ${f}`;
  }
  if (!isTemplateId(r.templateId)) return "has an invalid template id";
  if (!CRM_SOURCE_KEYS.has(r.source)) return "has an unknown source";
  if (!hasExactKeys(r.sale, ["type", "basis", "amount", "currency"]) || !validateSale(r.sale).ok) return "has an invalid sale";
  if (!STAGE_KEYS.has(r.stage)) return "has an unknown stage";
  if (r.stage === "won" ? !validateTerm(r.sale.type, r.term).ok : r.term !== null) return "has a term that does not match its stage and type";
  if (r.lost !== null) {
    if (!hasExactKeys(r.lost, ["reasonKey", "note", "at", "byAccountId"])) return "has an invalid lost record";
    if (!CRM_LOST_REASON_KEYS.has(r.lost.reasonKey) || !isoString(r.lost.at) || !positiveId(r.lost.byAccountId)) return "has an invalid lost record";
    if (!(r.lost.note === null || validStoredNote(r.lost.note)) || (r.lost.reasonKey === "other" && r.lost.note === null)) return "has an invalid lost note";
  }
  if (typeof r.existingAtCreation !== "boolean") return "has an invalid existingAtCreation";
  if (!Array.isArray(r.history) || !r.history.length) return "has no history";
  for (let i = 0; i < r.history.length; i++) {
    const bad = historyEntryProblem(r.history[i], i);
    if (bad) return `history entry ${i} ${bad}`;
  }
  if (!Number.isSafeInteger(r.version) || r.version < 1) return "has an invalid version";
  if (!isoString(r.createdAt) || !isoString(r.updatedAt)) return "has an invalid timestamp";
  return null;
}

// ── Round 1b: service template ids (contract 1.2) ──────────────────────────────────────────────────
const TEMPLATE_ID = /^tpl_[0-9a-f]{32}$/;
export function isTemplateId(value) { return typeof value === "string" && TEMPLATE_ID.test(value); }
export function newTemplateId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return `tpl_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
// { missing: [index…], duplicated: [id…] } for a template list. A duplicated id is never offered to the CRM:
// which of the two an opportunity meant cannot be known.
export function templateIdProblems(list) {
  const missing = []; const seen = new Map();
  (Array.isArray(list) ? list : []).forEach((t, i) => {
    if (!isTemplateId(t?.id)) { missing.push(i); return; }
    seen.set(t.id, (seen.get(t.id) || 0) + 1);
  });
  return { missing, duplicated: [...seen].filter(([, n]) => n > 1).map(([id]) => id) };
}

// ── Round 1b: the exchange rate and the settings file (contract 1.3) ───────────────────────────────
// "13.45" → { rate: "13.45", scaled: 134500 }. 1-4 integer digits, up to 4 decimals, above zero.
export function parseExchangeRate(raw) {
  const text = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : typeof raw === "string" ? raw.trim() : null;
  const m = text === null ? null : /^(\d{1,4})(?:\.(\d{1,4}))?$/.exec(text);
  if (!m) return { ok: false, code: "RATE_INVALID" };
  const whole = Number(m[1]);
  const decimals = (m[2] || "").replace(/0+$/, "");
  const scaled = whole * 10000 + Number((decimals || "").padEnd(4, "0") || 0);
  if (scaled <= 0) return { ok: false, code: "RATE_INVALID" };
  return { ok: true, value: { rate: decimals ? `${whole}.${decimals}` : String(whole), scaled } };
}
export function validateCrmSettings(value) {
  if (!hasExactKeys(value, ["version", "exchangeRate"])) return { ok: false, reason: "the file does not hold { version, exchangeRate }" };
  if (!Number.isSafeInteger(value.version) || value.version < 0) return { ok: false, reason: "the version is invalid" };
  const x = value.exchangeRate;
  if (x === null) return { ok: true, value };
  if (!hasExactKeys(x, ["rate", "scaled", "asOf", "updatedAt", "updatedByAccountId"])) return { ok: false, reason: "the exchange rate has the wrong fields" };
  const parsed = parseExchangeRate(x.rate);
  if (!parsed.ok || typeof x.rate !== "string" || parsed.value.scaled !== x.scaled) return { ok: false, reason: "the exchange rate and its scaled value disagree" };
  if (!isCalendarDate(x.asOf) || !isoString(x.updatedAt) || !positiveId(x.updatedByAccountId)) return { ok: false, reason: "the exchange rate has an invalid date or actor" };
  return { ok: true, value };
}

// Contract 1.2, the sequence. `sequence` is the parsed file ({highWater}) or null when absent/malformed.
// Returns { ok:true, highWater, write } or { ok:false, code, reason }.
export function decideCrmSequence({ sequence, records, ledgerMaxRecordId = 0, hasCrmAudit = false, init = false }) {
  const recordMax = records.reduce((m, r) => Math.max(m, Number(r?.id) || 0), 0);
  const floor = Math.max(recordMax, Number(ledgerMaxRecordId) || 0);
  const valid = sequence && typeof sequence === "object" && !Array.isArray(sequence)
    && Number.isSafeInteger(sequence.highWater) && sequence.highWater >= 0;
  if (!valid) {
    if (!records.length && !hasCrmAudit) return { ok: true, highWater: 0, write: true };
    if (init) return { ok: true, highWater: floor, write: true };
    return { ok: false, code: "CRM_SEQUENCE_UNAVAILABLE", reason: "crm-sequence.json is missing or malformed while CRM records exist" };
  }
  if (sequence.highWater < floor) {
    if (init) return { ok: true, highWater: floor, write: true };
    return { ok: false, code: "CRM_SEQUENCE_BEHIND", reason: `crm-sequence.json (${sequence.highWater}) is below the largest record id (${floor})` };
  }
  return { ok: true, highWater: sequence.highWater, write: false };
}

// ── Rounds 2 and 3: engagements (plan §2.2) ───────────────────────────────────────────────────────
// One record per service per client per term, in the same store and id space as clients and opportunities.
// The opportunity never changes shape: "work started" and "signed" are read off its engagement.
export const CRM_ENGAGEMENT_STATES = Object.freeze(CRM_ENGAGEMENT_STATE_LABELS.map((item) => item.key));
export const CRM_SIGNED_STATES = Object.freeze(["active", "completed", "lapsed", "renewed"]);
export const CRM_LIVE_STATES = Object.freeze(["provisional", "active"]);
export const CRM_HANDOVER_STATES = Object.freeze(CRM_HANDOVER_STATE_LABELS.map((item) => item.key));
export const CRM_HANDOVER_DONE_STATES = Object.freeze(["created", "already_existed"]);
// Q30: 60 days for recurring work, until the Administrator sets the renewal settings' default (round 5, used at Start
// work and Sign; a stored noticeDays is never rewritten); null for a one-off.
export const CRM_NOTICE_DAYS_DEFAULT = 60;
export const CRM_NOTICE_DAYS_MAX = 365;
// Q34: "today" is the calendar date in one named zone, never the browser's and never UTC by accident.
export const CRM_TIME_ZONE = "Africa/Cairo";
export const CRM_WORKLOAD_TASK_LIMIT = 2000;

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const missingOr = (v, test) => v === undefined || v === null || test(v);
const validNoticeDays = (v) => Number.isSafeInteger(v) && v >= 1 && v <= CRM_NOTICE_DAYS_MAX;
// Every refusal: { ok:false, status, code, extra }. The route answers crmFail(res, status, code, extra).
const refuse = (status, code, extra = {}) => ({ ok: false, status, code, extra });
// The time a decision stamps: the caller's `now` (an ISO string or epoch ms); the clock only when none is given.
const stampOf = (now) => (typeof now === "string" && isoString(now) ? now
  : new Date(Number.isFinite(now) ? now : Date.now()).toISOString());

// ── Rounds 5 and 6: the renewal settings (plan §2.4) ──────────────────────────────────────────────────
// Firm-wide, in their OWN file, crm-renewal-settings.json: crm-settings.json must hold exactly { version, exchangeRate }
// (validateCrmSettings above), so an older build would refuse an extended file and lose the AED rate. Declared HERE,
// below every constant and helper they read (CRM_NOTICE_DAYS_DEFAULT, CRM_NOTICE_DAYS_MAX, refuse, stampOf): a
// constant placed above them would throw at load and the server could not boot.
//   { version, feeFloorPercent, suggestedUpliftPercent, defaultNoticeDays, updatedAt, updatedByAccountId, …later keys }
// The loader is TOLERANT: an unknown key is accepted, and every write keeps it (the prior object is spread first). A
// later round adds a key; it never narrows or widens a known one.
export const CRM_RENEWAL_SETTINGS_FIELDS = Object.freeze(["feeFloorPercent", "suggestedUpliftPercent", "defaultNoticeDays"]);
export const CRM_RENEWAL_SETTINGS_DEFAULTS = Object.freeze({ feeFloorPercent: 12, suggestedUpliftPercent: 15, defaultNoticeDays: CRM_NOTICE_DAYS_DEFAULT });
export const CRM_RENEWAL_SETTINGS_BOUNDS = Object.freeze({ feeFloorPercent: Object.freeze([0, 100]),
  suggestedUpliftPercent: Object.freeze([0, 100]), defaultNoticeDays: Object.freeze([1, CRM_NOTICE_DAYS_MAX]) });
const settingInBounds = (field, v) => Number.isSafeInteger(v)
  && v >= CRM_RENEWAL_SETTINGS_BOUNDS[field][0] && v <= CRM_RENEWAL_SETTINGS_BOUNDS[field][1];

// { ok:true, value } | { ok:false, reason }. A file that fails this is backed up and never written; the defaults apply
// and the CRM stays on.
export function validateCrmRenewalSettings(value) {
  if (!isPlainObject(value)) return { ok: false, reason: "the file does not hold a JSON object" };
  if (!Number.isSafeInteger(value.version) || value.version < 1) return { ok: false, reason: "the version is invalid" };
  for (const field of CRM_RENEWAL_SETTINGS_FIELDS) {
    const [min, max] = CRM_RENEWAL_SETTINGS_BOUNDS[field];
    if (!settingInBounds(field, value[field])) return { ok: false, reason: `${field} is not a whole number from ${min} to ${max}` };
  }
  if (!isoString(value.updatedAt) || !positiveId(value.updatedByAccountId)) return { ok: false, reason: "the update time or actor is invalid" };
  return { ok: true, value };
}

// The three values in force, field by field: a value that is missing or out of range is its default. Takes the
// settings getter's answer ({ feeFloorPercent, suggestedUpliftPercent, defaultNoticeDays }), renewalSettingsValues'
// answer ({ values, … }), a stored file, or null.
export function renewalSettingsOrDefaults(values) {
  const v = isPlainObject(values?.values) ? values.values : isPlainObject(values) ? values : {};
  return {
    feeFloorPercent: settingInBounds("feeFloorPercent", v.feeFloorPercent) ? v.feeFloorPercent : CRM_RENEWAL_SETTINGS_DEFAULTS.feeFloorPercent,
    suggestedUpliftPercent: settingInBounds("suggestedUpliftPercent", v.suggestedUpliftPercent) ? v.suggestedUpliftPercent : CRM_RENEWAL_SETTINGS_DEFAULTS.suggestedUpliftPercent,
    defaultNoticeDays: settingInBounds("defaultNoticeDays", v.defaultNoticeDays) ? v.defaultNoticeDays : CRM_RENEWAL_SETTINGS_DEFAULTS.defaultNoticeDays,
  };
}
// A decision's options carry the settings as `settings` (the getter's answer) or as the three fields themselves.
const settingsIn = (options) => renewalSettingsOrDefaults(isPlainObject(options?.settings) ? options.settings : options);

// The settings in force, from the stored file (`file`: null, or anything invalid, means absent) and `unavailable`
// (truthy while the file is malformed: the defaults apply). Answers the three values flat AND under `values`, with
// the file's state: { feeFloorPercent, suggestedUpliftPercent, defaultNoticeDays, values: { …the same three },
// stored, version, updatedAt }. Absent or unavailable: the defaults, stored:false, version 0. Never the actor (the
// rate read leaves it out too).
export function renewalSettingsValues(file, unavailable = null) {
  const usable = !unavailable && validateCrmRenewalSettings(file).ok;
  const values = usable ? renewalSettingsOrDefaults(file) : { ...CRM_RENEWAL_SETTINGS_DEFAULTS };
  return { ...values, values: { ...values }, stored: usable, version: usable ? file.version : 0, updatedAt: usable ? file.updatedAt : null };
}

// Route 18 (PUT /integrations/crm/renewal-settings), after the Settings guard and the unavailable check (both in
// server/index.js). `current` is the stored file or renewalSettingsValues' answer (only its `version` is read for the
// version check; null means version 0). The body is closed: { version, feeFloorPercent, suggestedUpliftPercent,
// defaultNoticeDays }, all three values required (a PUT replaces them). Refusal order: VERSION_REQUIRED,
// VERSION_CONFLICT { currentVersion }, FIELD_NOT_EDITABLE (an unknown key), SETTING_INVALID { field, min, max }.
// Answers { ok:true, status:200, values, next }: `next` is the whole file to write when `current` is the stored file
// and `actorId` is given (the stored object spread first, so every unknown key is kept), else null.
export function decideRenewalSettingsPut(current, body, { now, actorId } = {}) {
  const b = isPlainObject(body) ? body : {};
  const prior = validateCrmRenewalSettings(current).ok ? current : null;
  const currentVersion = isPlainObject(current) && Number.isSafeInteger(current.version) && current.version >= 0 ? current.version : 0;
  if (!Number.isSafeInteger(b.version)) return refuse(400, "VERSION_REQUIRED");
  if (b.version !== currentVersion) return refuse(409, "VERSION_CONFLICT", { currentVersion });
  if (Object.keys(b).some((k) => k !== "version" && !CRM_RENEWAL_SETTINGS_FIELDS.includes(k))) return refuse(400, "FIELD_NOT_EDITABLE");
  for (const field of CRM_RENEWAL_SETTINGS_FIELDS) {
    if (!settingInBounds(field, b[field])) {
      const [min, max] = CRM_RENEWAL_SETTINGS_BOUNDS[field];
      return refuse(400, "SETTING_INVALID", { field, min, max });
    }
  }
  const values = { feeFloorPercent: b.feeFloorPercent, suggestedUpliftPercent: b.suggestedUpliftPercent, defaultNoticeDays: b.defaultNoticeDays };
  const next = { ...(prior || {}), ...values, version: currentVersion + 1, updatedAt: stampOf(now), updatedByAccountId: Number(actorId) };
  // `next` is offered only when the loader would accept it at the next boot.
  return { ok: true, status: 200, values, next: validateCrmRenewalSettings(next).ok ? next : null };
}

// The loader's rule for one engagement. Every field a later round cannot have changed is checked; optional
// fields may be missing or null; there is no exact-key check on the record itself (a later round may add keys),
// and a handover is checked only for its state, against all seven the handover can ever reach.
export function engagementShapeProblem(r) {
  if (!isPlainObject(r)) return "is not an object";
  for (const f of ["companyId", "clientId", "createdByAccountId", "updatedByAccountId"]) {
    if (!positiveId(r[f])) return `has an invalid ${f}`;
  }
  if (!missingOr(r.opportunityId, positiveId)) return "has an invalid opportunityId";
  if (!isTemplateId(r.templateId)) return "has an invalid template id";
  if (!hasExactKeys(r.sale, ["type", "basis", "amount", "currency"]) || !validateSale(r.sale).ok) return "has an invalid sale";
  if (!validateTerm(r.sale.type, r.term).ok) return "has a term that does not match its type";
  if (!CRM_ENGAGEMENT_STATES.includes(r.state)) return "has an unknown state";
  if (!missingOr(r.handover, (h) => isPlainObject(h) && CRM_HANDOVER_STATES.includes(h.state))) return "has an invalid handover";
  for (const f of ["workStartedAt", "signedAt", "completedAt"]) {
    if (!missingOr(r[f], isoString)) return `has an invalid ${f}`;
  }
  for (const f of ["workStartedByAccountId", "signedByAccountId", "completedByAccountId"]) {
    if (!missingOr(r[f], positiveId)) return `has an invalid ${f}`;
  }
  if (!missingOr(r.depositReceived, (v) => typeof v === "boolean")) return "has an invalid depositReceived";
  if (!missingOr(r.noticeDays, validNoticeDays)) return "has an invalid noticeDays";
  if (!missingOr(r.cancelled, isPlainObject) || !missingOr(r.followUp, isPlainObject)) return "has an invalid cancelled or follow-up record";
  // Rounds 5 and 6: loose checks only (plan §2.2). No reason, stage or state-agreement rule: a later round may store
  // more here without a rollback to this build refusing the store.
  if (!missingOr(r.renewal, isPlainObject) || !missingOr(r.lapse, isPlainObject)) return "has an invalid renewal or lapse record";
  if (!missingOr(r.previousTermId, positiveId)) return "has an invalid previousTermId";
  if (!Number.isSafeInteger(r.version) || r.version < 1) return "has an invalid version";
  if (!isoString(r.createdAt) || !isoString(r.updatedAt)) return "has an invalid timestamp";
  return null;
}

// ── Dates (Q34) ──
let cairoDateFormat = null;
// "YYYY-MM-DD" in Africa/Cairo at `nowMs`; the UTC date if the host cannot format that zone; null for a time
// that is not a number.
export function crmToday(nowMs = Date.now()) {
  const date = new Date(Number(nowMs));
  if (!Number.isFinite(date.getTime())) return null;
  try {
    cairoDateFormat ??= new Intl.DateTimeFormat("en-US", { timeZone: CRM_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", numberingSystem: "latn" });
    const parts = {};
    for (const part of cairoDateFormat.formatToParts(date)) parts[part.type] = part.value;
    if (/^\d{4}$/.test(parts.year) && /^\d{2}$/.test(parts.month) && /^\d{2}$/.test(parts.day)) return `${parts.year}-${parts.month}-${parts.day}`;
  } catch { /* the UTC date below */ }
  return date.toISOString().slice(0, 10);
}
// The Cairo calendar date of an ISO timestamp, or null.
export function crmDateOf(iso) {
  return isoString(iso) ? crmToday(Date.parse(iso)) : null;
}
const pad2 = (n) => String(n).padStart(2, "0");
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
function addDays(day, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day));
  return m ? ymd(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n)) : null;
}
function monthEndOf(day) {
  const m = /^(\d{4})-(\d{2})/.exec(String(day));
  return m ? ymd(Date.UTC(Number(m[1]), Number(m[2]), 0)) : null;
}
const dayMs = (day) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
// Rounds 5 and 6: calendar arithmetic on "YYYY-MM-DD" days, never on a clock. `day` plus `n` whole days, or null.
export function crmAddDays(day, n) {
  return Number.isSafeInteger(n) ? addDays(day, n) : null;
}
// Whole days from `from` to `to` (negative when `to` is earlier), or null.
export function crmDaysBetween(from, to) {
  const a = dayMs(from); const b = dayMs(to);
  return a === null || b === null ? null : Math.round((b - a) / 86_400_000);
}
// Q27: the first month of the term after `term` ({ start: "YYYY-MM", months }, or an engagement carrying one), as
// "YYYY-MM": the month after its last month. null for anything that is not a valid recurring term. Whether the NEXT
// term is itself valid (the year-2100 edge) is validateTerm's question, asked by decideRenew and renewalView.
export function crmNextTermStart(term) {
  const t = isPlainObject(term) && isPlainObject(term.term) ? term.term : term;
  if (!validateTerm("recurring", t).ok) return null;
  const [year, month] = t.start.split("-").map(Number);
  const next = year * 12 + (month - 1) + t.months;
  return `${Math.floor(next / 12)}-${pad2((next % 12) + 1)}`;
}

// { termStart, termEnd } as "YYYY-MM-DD" (either may be null). Recurring: the first of the start month to the
// last day of month start + months - 1. One-time: the Cairo date work started (else the date it was signed) to
// the agreed end (Q21).
export function engagementTermDates(e) {
  const term = e?.term;
  if (e?.sale?.type === "recurring" && validateTerm("recurring", term).ok) {
    const [year, month] = term.start.split("-").map(Number);
    const last = year * 12 + (month - 1) + term.months - 1;
    return { termStart: `${term.start}-01`, termEnd: monthEndOf(`${Math.floor(last / 12)}-${pad2((last % 12) + 1)}`) };
  }
  if (e?.sale?.type === "one_time" && validateTerm("one_time", term).ok) {
    return { termStart: crmDateOf(e.workStartedAt) ?? crmDateOf(e.signedAt), termEnd: term.end };
  }
  return { termStart: null, termEnd: null };
}

// The per-engagement flags (never stored). `today` is crmToday(nowMs); both default to now.
export function engagementDerived(e, today = null, nowMs = null) {
  const clock = nowMs === null || nowMs === undefined ? Date.now() : Number(nowMs);
  const day = typeof today === "string" && today ? today : crmToday(clock);
  const { termStart, termEnd } = engagementTermDates(e);
  const recurringActive = e?.sale?.type === "recurring" && e?.state === "active" && termEnd !== null && day !== null;
  const overdue = recurringActive && day > termEnd;
  const notice = validNoticeDays(e?.noticeDays) ? e.noticeDays : CRM_NOTICE_DAYS_DEFAULT;
  const renewalDue = recurringActive && !overdue && day >= addDays(termEnd, -notice);
  let daysUnsigned = null;
  if (e?.state === "provisional" && isoString(e.workStartedAt) && Number.isFinite(clock)) {
    daysUnsigned = Math.max(0, Math.floor((clock - Date.parse(e.workStartedAt)) / 86_400_000));
  }
  return { termStart, termEnd, overdue, renewalDue, daysUnsigned, signed: CRM_SIGNED_STATES.includes(e?.state) };
}

// Rounds 5 and 6 (G4, Renewals): the renewal timing of one engagement, never stored. noticeOpens is the term end
// minus the notice days (recurring only); daysToEnd is the term end minus today in whole days, negative when overdue;
// watching is recurring, active, neither overdue nor due. overdue and renewalDue are engagementDerived's.
export function crmRenewalTiming(e, today = null) {
  const day = typeof today === "string" && today ? today : crmToday(Date.now());
  const d = engagementDerived(e, day);
  const recurring = e?.sale?.type === "recurring";
  const notice = validNoticeDays(e?.noticeDays) ? e.noticeDays : CRM_NOTICE_DAYS_DEFAULT;
  return {
    noticeOpens: recurring && d.termEnd ? addDays(d.termEnd, -notice) : null,
    daysToEnd: d.termEnd ? crmDaysBetween(day, d.termEnd) : null,
    watching: recurring && e?.state === "active" && d.termEnd !== null && !d.overdue && !d.renewalDue,
    overdue: d.overdue, renewalDue: d.renewalDue,
  };
}

// ── Lookups ──
const engagementsIn = (records) => (Array.isArray(records) ? records : []).filter((r) => r?.kind === "engagement");
// THE engagement of an opportunity: the one that is not cancelled (the loader allows at most one), or null. A
// cancelled one (Lost after Start work) does not count: the reopened opportunity may start work again.
export function engagementForOpportunity(records, opportunityId) {
  return engagementsIn(records).find((r) => r.opportunityId === opportunityId && r.state !== "cancelled") || null;
}
// opportunityId -> that engagement, for a list built once per request.
export function engagementsByOpportunity(records) {
  const map = new Map();
  for (const r of engagementsIn(records)) if (r.state !== "cancelled" && r.opportunityId !== null && r.opportunityId !== undefined) map.set(r.opportunityId, r);
  return map;
}
// A live (provisional or active) engagement of the same client and service, other than the one of
// `exceptOpportunityId` and other than the engagement `exceptEngagementId` (round 5: Renew passes the term it
// renews): Start work, Sign and Renew refuse to open a second one (ENGAGEMENT_OVERLAP). By state, not by dates
// (plan §3). A renewal term has opportunityId null, so it never equals an opportunity's id and always counts.
export function liveEngagementFor(records, { clientId, templateId, exceptOpportunityId = null, exceptEngagementId = null } = {}) {
  const except = exceptOpportunityId === null || exceptOpportunityId === undefined ? null : exceptOpportunityId;
  const exceptId = exceptEngagementId === null || exceptEngagementId === undefined ? null : exceptEngagementId;
  return engagementsIn(records).find((r) => r.clientId === clientId && r.templateId === templateId
    && CRM_LIVE_STATES.includes(r.state) && (except === null || r.opportunityId !== except)
    && (exceptId === null || r.id !== exceptId)) || null;
}

// ── Decisions (plan §2.4). Each takes the records it judges and answers { ok:false, status, code, extra } or
// { ok:true, … }; the route only addresses, commits and answers. ──
// The checks Start work and Sign share, in the contract's order, up to the idempotent answer.
function wonProblem(o) {
  if (!o) return refuse(404, "NOT_FOUND");
  if (o.lost) return refuse(409, "OPPORTUNITY_LOST");
  if (o.stage !== "won") return refuse(409, "NOT_WON");
  if (!validateTerm(o.sale?.type, o.term).ok) return refuse(400, "TERM_INVALID");
  return null;
}
const overlapFor = (o, overlap, records) => (overlap !== undefined ? overlap
  : liveEngagementFor(records, { clientId: o.clientId, templateId: o.templateId, exceptOpportunityId: o.id }));

// W1. `engagement` is engagementForOpportunity(…) and `overlap` liveEngagementFor(…); either may be left out
// when `records` is given. Answers { ok:true, already:true, status:200, engagement } when work has started or
// the deal is signed, else { ok:true, already:false, status:201, mode:"create" }.
export function decideStartWork({ opportunity: o, client, engagement, overlap, records } = {}) {
  const bad = wonProblem(o);
  if (bad) return bad;
  const e = engagement !== undefined ? engagement : engagementForOpportunity(records, o.id);
  if (e) return { ok: true, already: true, status: 200, engagement: e };
  if (!client || client.archived) return refuse(400, "CLIENT_ARCHIVED");
  const other = overlapFor(o, overlap, records);
  if (other) return refuse(409, "ENGAGEMENT_OVERLAP", { engagementId: other.id });
  return { ok: true, already: false, status: 201, mode: "create" };
}

// W2. body: { depositReceived?: boolean, noticeDays?: 1-365 (recurring only), engagementVersion (required
// when work has started: a fee edited after the signer loaded the page is caught) }. Answers:
//   { ok:true, already:true, status:200, engagement }                       already signed or further along
//   { ok:true, mode:"activate", status:200, engagement, next }              provisional -> active; `next` is
//                                                                            assigned onto it (handover kept)
//   { ok:true, mode:"create", status:201, depositReceived, noticeDays }     for newEngagementRecord(state active)
// Round 5: `defaultNoticeDays` (optional; the renewal settings' default) is used in place of CRM_NOTICE_DAYS_DEFAULT
// when neither the body nor a provisional engagement gives a notice. Left out, nothing changes.
export function decideSign({ opportunity: o, client, engagement, overlap, body, records, now, actorId, defaultNoticeDays } = {}) {
  const bad = wonProblem(o);
  if (bad) return bad;
  const b = isPlainObject(body) ? body : {};
  const e = engagement !== undefined ? engagement : engagementForOpportunity(records, o.id);
  if (e && e.state !== "provisional") return { ok: true, already: true, status: 200, engagement: e };
  const recurring = (e ? e.sale.type : o.sale.type) === "recurring";
  if (has(b, "depositReceived") && typeof b.depositReceived !== "boolean") return refuse(400, "FIELD_INVALID");
  if (has(b, "noticeDays") && !(recurring ? validNoticeDays(b.noticeDays) : b.noticeDays === null)) return refuse(400, "FIELD_INVALID");
  if (e) {
    if (!Number.isSafeInteger(b.engagementVersion)) return refuse(400, "VERSION_REQUIRED");
    if (b.engagementVersion !== e.version) return refuse(409, "VERSION_CONFLICT", { currentEngagementVersion: e.version });
  }
  if (!client || client.archived) return refuse(400, "CLIENT_ARCHIVED");
  const depositReceived = has(b, "depositReceived") ? b.depositReceived : (typeof e?.depositReceived === "boolean" ? e.depositReceived : null);
  const noticeDays = !recurring ? null : has(b, "noticeDays") ? b.noticeDays
    : validNoticeDays(e?.noticeDays) ? e.noticeDays : validNoticeDays(defaultNoticeDays) ? defaultNoticeDays : CRM_NOTICE_DAYS_DEFAULT;
  if (e) {
    return { ok: true, already: false, mode: "activate", status: 200, engagement: e,
      next: { state: "active", signedAt: stampOf(now), signedByAccountId: actorId ?? null, depositReceived, noticeDays } };
  }
  const other = overlapFor(o, overlap, records);
  if (other) return refuse(409, "ENGAGEMENT_OVERLAP", { engagementId: other.id });
  return { ok: true, already: false, mode: "create", status: 201, depositReceived, noticeDays };
}

// The new engagement of W1 (state "provisional") or W2's create path (state "active"), as ONE object literal:
// the opportunity's company, client, service, sale and Won term are copied, and the handover is queued.
// Refuses (throws, before anything is written) to build a record the loader would refuse at the next boot.
export function newEngagementRecord({ id, opportunity: o, state = "provisional", now, actorId, depositReceived = null, noticeDays = null } = {}) {
  const at = stampOf(now);
  const actor = Number(actorId);
  const provisional = state !== "active";
  const record = {
    kind: "engagement", id, companyId: o.companyId, clientId: o.clientId, opportunityId: o.id, templateId: o.templateId,
    sale: { type: o.sale.type, basis: o.sale.basis, amount: o.sale.amount, currency: o.sale.currency },
    term: validateTerm(o.sale.type, o.term).value ?? null,
    state: provisional ? "provisional" : "active",
    workStartedAt: provisional ? at : null, workStartedByAccountId: provisional ? actor : null,
    signedAt: provisional ? null : at, signedByAccountId: provisional ? null : actor,
    depositReceived: typeof depositReceived === "boolean" ? depositReceived : null,
    noticeDays: o.sale.type === "recurring" ? (validNoticeDays(noticeDays) ? noticeDays : CRM_NOTICE_DAYS_DEFAULT) : null,
    completedAt: null, completedByAccountId: null, cancelled: null, followUp: null,
    handover: { state: "queued", queuedAt: at, queuedByAccountId: actor, queuedBy: provisional ? "start_work" : "sign" },
    version: 1, createdAt: at, createdByAccountId: actor, updatedAt: at, updatedByAccountId: actor,
  };
  const bad = engagementShapeProblem(record);
  if (bad) throw new Error(`[crm] refusing to build engagement ${id}: it ${bad}`);
  return record;
}

// W3, after the version check. Editable: notice and deposit until the engagement is closed; the term while the
// handover is queued, refused or failed with nothing delivered (crmHandoverTermEditable, round 4b); the fee
// (basis, amount, currency) while provisional. Never the type. `version` and `companyId` (a scope hint) may be
// present. Answers { ok:true, next, changed }: `next` is assigned onto it.
const ENGAGEMENT_EDITABLE_FIELDS = ["noticeDays", "depositReceived", "term", "basis", "amount", "currency"];
const ENGAGEMENT_ADDRESS_FIELDS = ["version", "companyId"];
export function decideEngagementPatch(e, body) {
  const b = isPlainObject(body) ? body : {};
  if (Object.keys(b).some((k) => !ENGAGEMENT_EDITABLE_FIELDS.includes(k) && !ENGAGEMENT_ADDRESS_FIELDS.includes(k))) return refuse(400, "FIELD_NOT_EDITABLE");
  if (!ENGAGEMENT_EDITABLE_FIELDS.some((k) => has(b, k))) return refuse(400, "NO_CHANGES");
  if (!CRM_LIVE_STATES.includes(e.state)) return refuse(409, "ENGAGEMENT_STATE");
  const recurring = e.sale.type === "recurring";
  if (has(b, "noticeDays") && !(recurring ? validNoticeDays(b.noticeDays) : b.noticeDays === null)) return refuse(400, "FIELD_INVALID");
  if (has(b, "depositReceived") && !(b.depositReceived === null || typeof b.depositReceived === "boolean")) return refuse(400, "FIELD_INVALID");
  let term = validateTerm(e.sale.type, e.term).value ?? e.term;
  if (has(b, "term")) {
    const checked = validateTerm(e.sale.type, b.term);
    if (!checked.ok) return refuse(400, "TERM_INVALID");
    if (!crmHandoverTermEditable(e.handover)) return refuse(409, "HANDOVER_STARTED");
    term = checked.value;
  }
  let sale = { type: e.sale.type, basis: e.sale.basis, amount: e.sale.amount, currency: e.sale.currency };
  if (["basis", "amount", "currency"].some((k) => has(b, k))) {
    if (e.state !== "provisional") return refuse(409, "SALE_LOCKED");
    const checked = validateSale({ type: e.sale.type, basis: has(b, "basis") ? b.basis : e.sale.basis,
      amount: has(b, "amount") ? b.amount : e.sale.amount, currency: has(b, "currency") ? b.currency : e.sale.currency });
    if (!checked.ok) return refuse(400, checked.code);
    sale = checked.value;
  }
  const noticeDays = has(b, "noticeDays") ? b.noticeDays : (e.noticeDays ?? null);
  const depositReceived = has(b, "depositReceived") ? b.depositReceived : (e.depositReceived ?? null);
  const changed = [
    ...["basis", "amount", "currency"].filter((k) => sale[k] !== e.sale[k]),
    ...(JSON.stringify(term) !== JSON.stringify(e.term) ? ["term"] : []),
    ...(noticeDays !== (e.noticeDays ?? null) ? ["noticeDays"] : []),
    ...(depositReceived !== (e.depositReceived ?? null) ? ["depositReceived"] : []),
  ];
  return { ok: true, next: { sale, term, noticeDays, depositReceived }, changed };
}

// W4 (Q24): an ACTIVE one-time engagement is completed by any full-CRM user. The handover is left as it is.
// Round 4b: not while an attempt runs (HANDOVER_IN_PROGRESS), and not once the handover has recorded a delivery row
// or a project without finishing (HANDOVER_UNFINISHED: retry it first, so its outcome stays in the queue). A
// one-off whose handover delivered nothing (queued, refused, or failed before a delivery row) can still be
// completed: it was delivered without a CRM-made project.
export function decideComplete(e, { now, actorId } = {}) {
  if (e.state === "provisional") return refuse(409, "ENGAGEMENT_NOT_SIGNED");
  if (e.state !== "active") return refuse(409, "ENGAGEMENT_STATE");
  if (e.sale?.type !== "one_time") return refuse(400, "NOT_ONE_TIME");
  const h = e.handover;
  if (isPlainObject(h) && h.state === "in_progress") return refuse(409, "HANDOVER_IN_PROGRESS");
  if (crmHandoverDelivered(h) && !CRM_HANDOVER_DONE_STATES.includes(h.state)) return refuse(409, "HANDOVER_UNFINISHED");
  return { ok: true, next: { state: "completed", completedAt: stampOf(now), completedByAccountId: actorId ?? null } };
}

// W5 (Q25): a completed one-off is followed up once, by a new opportunity or by a dismissal with a note.
// `lookups`: { client (the engagement's), templateById(id), templateReady(t), openOpportunityFor(clientId,
// templateId), now, actorId } (or the looked-up `template`, `ready` and `open` instead of the three functions).
// Answers { ok:true, action:"dismiss", status:200, followUp } (assign followUp onto the engagement) or
// { ok:true, action:"create", status:201, client, templateId, sale, source } (the route builds the opportunity
// at stage "assessment" and sets followUp { kind:"opportunity", opportunityId, at, byAccountId } in ONE commit).
export function decideFollowUp(e, body, lookups = {}) {
  const b = isPlainObject(body) ? body : {};
  if (b.action !== "dismiss" && b.action !== "create") return refuse(400, "ACTION_INVALID");
  if (e.state !== "completed") return refuse(409, "ENGAGEMENT_STATE");
  if (e.sale?.type !== "one_time") return refuse(400, "NOT_ONE_TIME");
  if (e.followUp !== null && e.followUp !== undefined) return refuse(409, "FOLLOW_UP_DONE");
  if (b.action === "dismiss") {
    const note = validateNote(b.note);
    if (!note.ok) return refuse(400, note.code);
    return { ok: true, action: "dismiss", status: 200,
      followUp: { kind: "dismissed", note: note.value, at: stampOf(lookups.now), byAccountId: lookups.actorId ?? null } };
  }
  const client = lookups.client;
  if (!client || client.archived) return refuse(400, "CLIENT_ARCHIVED");
  if (client.companyId !== e.companyId) return refuse(400, "CLIENT_INVALID");
  const t = typeof lookups.templateById === "function" ? lookups.templateById(b.templateId) : (lookups.template ?? null);
  if (!t) return refuse(400, "SERVICE_UNKNOWN");
  if (!(typeof lookups.templateReady === "function" ? lookups.templateReady(t) : lookups.ready === true)) return refuse(400, "SERVICE_NOT_READY");
  // Q88: a Dubai client's currency defaults to AED.
  const sale = validateSale({ type: b.type, basis: b.basis, amount: b.amount, currency: has(b, "currency") ? b.currency : (client.dubai ? "AED" : "EGP") });
  if (!sale.ok) return refuse(400, sale.code);
  if (!CRM_SOURCE_KEYS.has(b.source)) return refuse(400, "FIELD_INVALID");
  const open = typeof lookups.openOpportunityFor === "function" ? lookups.openOpportunityFor(client.id, t.id) : (lookups.open ?? null);
  if (open) return refuse(409, "OPEN_OPPORTUNITY_EXISTS", { opportunityId: open.id });
  return { ok: true, action: "create", status: 201, client, templateId: t.id, sale: sale.value, source: b.source };
}

// ── Rounds 5 and 6: renewals and lapse (plan §2.2, §2.3) ──────────────────────────────────────────────
// Stored on the OLD term (new top-level keys only; the loader checks them loosely):
//   renewal = { review: { proposedAmount, note|null, floorPercent, belowFloor, at, byAccountId } | null,
//               proposedAt|null, proposedByAccountId|null, renewedAt|null, renewedByAccountId|null, nextTermId|null }
//   state "renewed" (route 16), or state "lapsed" with lapse = { reasonKey, note|null, at, byAccountId } (route 17)
// Both states were reserved in round 2. Nothing here adds a state, a handover state, a basis, a currency or a term
// shape, and nothing here touches an opportunity: a rollback to rounds 2-4 still loads the store.
const EMPTY_RENEWAL = Object.freeze({ review: null, proposedAt: null, proposedByAccountId: null, renewedAt: null, renewedByAccountId: null, nextTermId: null });
const renewalOf = (e) => ({ ...EMPTY_RENEWAL, ...(isPlainObject(e?.renewal) ? e.renewal : {}) });
// propose and renew take no body: their options may come second (like decideComplete) or third (like decideLapse).
const optionsOf = (second, third) => (isPlainObject(third) ? third : isPlainObject(second) ? second : {});
const clientIn = (records, id) => (Array.isArray(records) ? records : []).find((r) => r?.kind === "client" && r.id === id) || null;

// The refusals routes 14-17 share, in order: provisional → ENGAGEMENT_NOT_SIGNED; not active → ENGAGEMENT_STATE;
// not recurring → NOT_RECURRING.
function recurringTermProblem(e) {
  if (!isPlainObject(e)) return refuse(404, "NOT_FOUND");
  if (e.state === "provisional") return refuse(409, "ENGAGEMENT_NOT_SIGNED");
  if (e.state !== "active") return refuse(409, "ENGAGEMENT_STATE");
  if (e.sale?.type !== "recurring") return refuse(400, "NOT_RECURRING");
  return null;
}
// W4's two handover guards (decideComplete), shared by Renew and Lapse: never while an attempt runs, and never once a
// delivery row or a project is on record without the handover finishing.
function handoverProblem(h) {
  if (isPlainObject(h) && h.state === "in_progress") return refuse(409, "HANDOVER_IN_PROGRESS");
  if (crmHandoverDelivered(h) && !CRM_HANDOVER_DONE_STATES.includes(h.state)) return refuse(409, "HANDOVER_UNFINISHED");
  return null;
}
// A note that may be required. Absent, null or blank is "not given": NOTE_REQUIRED when required, else null. Anything
// else must be a valid note (NOTE_INVALID otherwise).
function noteChoice(raw, required) {
  const given = typeof raw === "string" ? raw.trim() !== "" : raw !== undefined && raw !== null;
  if (!given) return required ? refuse(400, "NOTE_REQUIRED") : { ok: true, value: null };
  const checked = validateNote(raw);
  return checked.ok ? { ok: true, value: checked.value } : refuse(400, checked.code);
}

// Q29: below the floor when proposed × 100 < amount × (100 + floor), in integers. Both amounts are on the term's own
// basis and currency.
export function renewalBelowFloor(proposedAmount, amount, floorPercent) {
  const p = Number(proposedAmount); const a = Number(amount); const f = Number(floorPercent);
  if (!Number.isSafeInteger(p) || !Number.isSafeInteger(a) || !Number.isSafeInteger(f)) return false;
  return BigInt(p) * 100n < BigInt(a) * BigInt(100 + f);
}
// Q29: the suggested fee = ceil(amount × (100 + uplift) / 100 / step) × step, where step is 500 when that value is
// 10,000 or more, 50 when it is 1,000 or more, and 1 otherwise; the same rule for AED. Integers only. null for an
// invalid amount; an uplift out of range is the default.
export function suggestRenewalFee(amount, upliftPercent) {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > CRM_AMOUNT_MAX) return null;
  const uplift = settingInBounds("suggestedUpliftPercent", upliftPercent) ? upliftPercent : CRM_RENEWAL_SETTINGS_DEFAULTS.suggestedUpliftPercent;
  const scaled = BigInt(amount) * BigInt(100 + uplift); // the uplifted value, × 100
  const step = scaled >= 1_000_000n ? 500n : scaled >= 100_000n ? 50n : 1n;
  const unit = 100n * step;
  const fee = ((scaled + unit - 1n) / unit) * step;
  const max = BigInt(CRM_AMOUNT_MAX);
  return Number(fee > max ? max : fee);
}

// The fee chain of a recurring term, oldest first: [{ termId, termStart, amount, basis, currency }], this term last.
// Walked back by previousTermId, in the term's company only, with a cycle guard of CRM_TERM_CHAIN_MAX terms. [] for
// one-time work.
export const CRM_TERM_CHAIN_MAX = 50;
export function feeHistory(e, records) {
  if (!isPlainObject(e) || e.sale?.type !== "recurring") return [];
  const byId = new Map(engagementsIn(records).map((r) => [r.id, r]));
  const chain = [];
  const seen = new Set();
  let term = e;
  while (isPlainObject(term) && !seen.has(term.id) && chain.length < CRM_TERM_CHAIN_MAX) {
    seen.add(term.id);
    chain.push({ termId: term.id, termStart: engagementTermDates(term).termStart,
      amount: term.sale?.amount ?? null, basis: term.sale?.basis ?? null, currency: term.sale?.currency ?? null });
    const previous = positiveId(term.previousTermId) ? byId.get(term.previousTermId) : null;
    term = previous && previous.companyId === e.companyId ? previous : null;
  }
  return chain.reverse();
}

// G4's `renewal` for one engagement (never stored): null for one-time work, else { stage, review, proposedAt,
// renewedAt, nextTermId, suggestedAmount, floorPercent, upliftPercent, nextTerm }. stage is a CRM_RENEWAL_STAGES key.
// nextTerm { start, months, termStart, termEnd } is the term Renew would create; null when this term is not active or
// the next term would be invalid (the year-2100 edge). `settings` is the settings getter's answer (or { settings }).
export function renewalView(e, settings = null) {
  if (!isPlainObject(e) || e.sale?.type !== "recurring") return null;
  const s = settingsIn(settings);
  const r = renewalOf(e);
  const review = isPlainObject(r.review) ? { ...r.review } : null;
  const stage = e.state === "renewed" || r.renewedAt ? "renewed" : r.proposedAt ? "proposed" : review ? "reviewed" : "due";
  let nextTerm = null;
  if (e.state === "active") {
    const start = crmNextTermStart(e.term);
    const checked = start ? validateTerm("recurring", { start, months: e.term.months }) : { ok: false };
    if (checked.ok) {
      const dates = engagementTermDates({ sale: { type: "recurring" }, term: checked.value });
      nextTerm = { start: checked.value.start, months: checked.value.months, termStart: dates.termStart, termEnd: dates.termEnd };
    }
  }
  return { stage, review, proposedAt: r.proposedAt ?? null, renewedAt: r.renewedAt ?? null, nextTermId: r.nextTermId ?? null,
    suggestedAmount: suggestRenewalFee(e.sale.amount, s.suggestedUpliftPercent),
    floorPercent: s.feeFloorPercent, upliftPercent: s.suggestedUpliftPercent, nextTerm };
}

// Route 14 (review), after the address and version checks. body: { proposedAmount, note? }. options: { settings (or
// feeFloorPercent), now, actorId }. Order: the shared state refusals; AMOUNT_INVALID (the validateSale amount rule);
// below the floor a note is required (NOTE_REQUIRED / NOTE_INVALID), at or above it a note is optional but checked.
// The floor is WARNED, never a block (Q29). A new review clears an earlier proposal. Answers { ok:true, status:200,
// belowFloor, floorPercent, review, next }: `next` is assigned onto the engagement.
export function decideRenewalReview(e, body, options = {}) {
  const bad = recurringTermProblem(e);
  if (bad) return bad;
  const b = isPlainObject(body) ? body : {};
  const proposedAmount = b.proposedAmount;
  if (!Number.isSafeInteger(proposedAmount) || proposedAmount < 1 || proposedAmount > CRM_AMOUNT_MAX) return refuse(400, "AMOUNT_INVALID");
  const floorPercent = settingsIn(options).feeFloorPercent;
  const belowFloor = renewalBelowFloor(proposedAmount, e.sale.amount, floorPercent);
  const note = noteChoice(b.note, belowFloor);
  if (!note.ok) return note;
  const o = isPlainObject(options) ? options : {};
  const review = { proposedAmount, note: note.value, floorPercent, belowFloor, at: stampOf(o.now), byAccountId: o.actorId ?? null };
  return { ok: true, status: 200, belowFloor, floorPercent, review,
    next: { renewal: { ...renewalOf(e), review, proposedAt: null, proposedByAccountId: null } } };
}

// Route 15 (propose). options: { now, actorId } (second or third argument). Order: the shared state refusals; no
// review → REVIEW_REQUIRED. Already proposed → { ok:true, already:true, status:200 }; else { ok:true, already:false,
// status:200, next } with the proposal stamped.
export function decideRenewalPropose(e, second = undefined, third = undefined) {
  const o = optionsOf(second, third);
  const bad = recurringTermProblem(e);
  if (bad) return bad;
  const r = renewalOf(e);
  if (!isPlainObject(r.review)) return refuse(409, "REVIEW_REQUIRED");
  if (r.proposedAt) return { ok: true, already: true, status: 200 };
  return { ok: true, already: false, status: 200, next: { renewal: { ...r, proposedAt: stampOf(o.now), proposedByAccountId: o.actorId ?? null } } };
}

// Q28: the next term's handover, from the old term's. null when the old handover is null or done (created or
// already_existed): the existing Odoo project continues, and nothing makes a second one. When the old handover
// delivered nothing (queued, refused, or failed with no delivery row): a fresh queued handover (queuedBy "renew")
// carrying the saved Project Manager and client choice. A running or unfinished handover is refused before this
// (decideRenew), and is answered null here.
export function renewalHandoverFor(h, { now, actorId } = {}) {
  if (!isPlainObject(h) || CRM_HANDOVER_DONE_STATES.includes(h.state)) return null;
  if (h.state === "in_progress" || crmHandoverDelivered(h)) return null;
  const at = stampOf(now);
  // One object literal (the plan's record rule): no computed-key writes onto the new handover.
  return {
    state: "queued", queuedAt: at, queuedByAccountId: actorId ?? null, queuedBy: "renew",
    ...(isSet(h.projectManagerAccountId) ? { projectManagerAccountId: h.projectManagerAccountId } : {}),
    ...(isSet(h.assignedByAccountId) ? { assignedByAccountId: h.assignedByAccountId } : {}),
    ...(isSet(h.assignedAt) ? { assignedAt: h.assignedAt } : {}),
    ...(isPlainObject(h.partnerChoice) ? { partnerChoice: { ...h.partnerChoice } } : {}),
  };
}

// Route 16 (renew). options (second or third argument): { records, client?, overlap?, settings?, now, actorId,
// nextId? }. Refusal order: the shared state refusals; no proposal → PROPOSAL_REQUIRED; HANDOVER_IN_PROGRESS;
// HANDOVER_UNFINISHED; an archived (or missing) client → CLIENT_ARCHIVED; another live engagement of the same client
// and service → ENGAGEMENT_OVERLAP { engagementId }; the next term invalid (the year-2100 edge) → TERM_INVALID.
// Answers { ok:true, status:201, term, amount, handover, noticeDays, at, oldChanges, oldChangesFor(nextId) }:
//   · term, amount, handover and noticeDays are newRenewalTermRecord's inputs (the body carries no term fields);
//   · oldChanges is assigned onto the OLD term: { state:"renewed", renewal:{ …, renewedAt, renewedByAccountId,
//     nextTermId } }. nextTermId is options.nextId when given, else null: call oldChangesFor(id) once the id is
//     allocated. It holds data only (no function), so it is safe to Object.assign.
export function decideRenew(e, second = undefined, third = undefined) {
  const o = optionsOf(second, third);
  const bad = recurringTermProblem(e);
  if (bad) return bad;
  const r = renewalOf(e);
  if (!r.proposedAt) return refuse(409, "PROPOSAL_REQUIRED");
  const busy = handoverProblem(e.handover);
  if (busy) return busy;
  const client = o.client !== undefined ? o.client : clientIn(o.records, e.clientId);
  if (!isPlainObject(client) || client.archived) return refuse(400, "CLIENT_ARCHIVED");
  const other = o.overlap !== undefined ? o.overlap
    : liveEngagementFor(o.records, { clientId: e.clientId, templateId: e.templateId, exceptEngagementId: e.id });
  if (other) return refuse(409, "ENGAGEMENT_OVERLAP", { engagementId: other.id });
  const start = crmNextTermStart(e.term);
  const checked = start ? validateTerm("recurring", { start, months: e.term.months }) : { ok: false };
  if (!checked.ok) return refuse(400, "TERM_INVALID");
  const at = stampOf(o.now);
  const actor = o.actorId ?? null;
  const noticeDays = validNoticeDays(e.noticeDays) ? e.noticeDays : settingsIn(o).defaultNoticeDays;
  const oldChangesFor = (nextTermId) => ({ state: "renewed",
    renewal: { ...r, renewedAt: at, renewedByAccountId: actor, nextTermId: positiveId(nextTermId) ? nextTermId : null } });
  return { ok: true, status: 201, term: checked.value, amount: isPlainObject(r.review) ? r.review.proposedAmount : null,
    handover: renewalHandoverFor(e.handover, { now: at, actorId: actor }), noticeDays, at,
    oldChanges: oldChangesFor(o.nextId ?? o.nextTermId ?? null), oldChangesFor };
}

// The NEXT term of a renewal, as ONE object literal (plan §2.2): the old term's company, client, service, type, basis
// and currency (never re-derived from the Dubai tag), the proposed amount, the term after the old one, opportunityId
// null (a copied opportunityId would make every build refuse the store: one non-cancelled engagement per
// opportunity), previousTermId the old term's id, signed now, notice copied (else the settings' default), handover per
// renewalHandoverFor (Q28). Refuses (throws, before anything is written) to build a record the loader would refuse.
export function newRenewalTermRecord({ id, previous: p, amount, term, handover, noticeDays = null, defaultNoticeDays = null, now, actorId } = {}) {
  if (!isPlainObject(p) || !isPlainObject(p.sale)) throw new Error(`[crm] refusing to build renewal term ${id}: it has no previous term`);
  const at = stampOf(now);
  const actor = Number(actorId);
  const fee = amount !== undefined ? amount : p.renewal?.review?.proposedAmount;
  const nextTerm = isPlainObject(term) ? term : { start: crmNextTermStart(p.term), months: p.term?.months };
  const notice = validNoticeDays(noticeDays) ? noticeDays : validNoticeDays(p.noticeDays) ? p.noticeDays
    : validNoticeDays(defaultNoticeDays) ? defaultNoticeDays : CRM_NOTICE_DAYS_DEFAULT;
  const queued = handover !== undefined ? handover : renewalHandoverFor(p.handover, { now: at, actorId: actor });
  const record = {
    kind: "engagement", id, companyId: p.companyId, clientId: p.clientId, templateId: p.templateId,
    opportunityId: null, previousTermId: p.id,
    sale: { type: p.sale.type, basis: p.sale.basis, amount: fee, currency: p.sale.currency },
    term: { start: nextTerm.start, months: nextTerm.months },
    state: "active", workStartedAt: null, workStartedByAccountId: null,
    signedAt: at, signedByAccountId: actor, depositReceived: null, noticeDays: notice,
    completedAt: null, completedByAccountId: null, cancelled: null, followUp: null, renewal: null, lapse: null,
    handover: isPlainObject(queued) ? { ...queued } : null,
    version: 1, createdAt: at, createdByAccountId: actor, updatedAt: at, updatedByAccountId: actor,
  };
  const bad = !positiveId(id) || id === p.id ? "has an invalid id"
    : p.sale.type !== "recurring" ? "does not renew a recurring term"
      : !positiveId(record.previousTermId) ? "has no previous term"
        : engagementShapeProblem(record);
  if (bad) throw new Error(`[crm] refusing to build renewal term ${id}: it ${bad}`);
  return record;
}

// Route 17 (lapse), after the address and version checks. body: { reasonKey, note? }. options: { now, actorId }.
// Order: the shared state refusals (only an active recurring term lapses, at any time: Q23); HANDOVER_IN_PROGRESS;
// HANDOVER_UNFINISHED; a reason not in CRM_LAPSE_REASON_KEYS → REASON_INVALID; "other" without a note →
// NOTE_REQUIRED, and a note that is given must be valid. Answers { ok:true, status:200, next } with
// next = { state:"lapsed", lapse:{ reasonKey, note, at, byAccountId } }.
export function decideLapse(e, body, { now, actorId } = {}) {
  const bad = recurringTermProblem(e);
  if (bad) return bad;
  const busy = handoverProblem(e.handover);
  if (busy) return busy;
  const b = isPlainObject(body) ? body : {};
  if (typeof b.reasonKey !== "string" || !CRM_LAPSE_REASON_KEYS.has(b.reasonKey)) return refuse(400, "REASON_INVALID");
  const note = noteChoice(b.note, b.reasonKey === "other");
  if (!note.ok) return note;
  return { ok: true, status: 200,
    next: { state: "lapsed", lapse: { reasonKey: b.reasonKey, note: note.value, at: stampOf(now), byAccountId: actorId ?? null } } };
}

// ── Summaries (never stored) ──
// "Finished, no follow-up yet" (Q25): a completed one-off with no follow-up recorded and no opportunity for its
// client created after it was completed. Computed, so it cannot go stale.
export function followUpDue(e, records) {
  if (e?.state !== "completed" || e?.sale?.type !== "one_time" || (e.followUp !== null && e.followUp !== undefined)) return false;
  const done = Date.parse(isoString(e.completedAt) ? e.completedAt : e.updatedAt);
  return !(Array.isArray(records) ? records : []).some((r) => r?.kind === "opportunity" && r.clientId === e.clientId
    && Date.parse(r.createdAt) > done);
}

// Client status (Q26 default), from ONE client's engagements. Cancelled engagements are ignored; none left
// (or none at all) is "prospect" (Q12). The first rule that matches wins. Label: CRM_LABELS[CRM_CLIENT_STATUS[key]].
export function crmClientStatus(engagements, today) {
  const list = (Array.isArray(engagements) ? engagements : []).filter((e) => e && e.state !== "cancelled");
  if (!list.length) return "prospect";
  const flags = list.map((e) => engagementDerived(e, today));
  if (flags.some((d) => d.overdue)) return "renewal_overdue";
  if (list.some((e) => e.state === "provisional")) return "unsigned";
  if (flags.some((d) => d.renewalDue)) return "renewal_due";
  if (list.some((e) => e.state === "active" && e.sale?.type === "recurring")) return "retained";
  if (list.some((e) => e.sale?.type === "one_time" && (e.state === "active" || e.state === "completed"))) return "project";
  if (list.some((e) => e.state === "lapsed")) return "churned";
  return "prospect";
}

// What a client has running now: its provisional and active engagements, by id.
export function crmEngagementRunning(engagements) {
  return (Array.isArray(engagements) ? engagements : []).filter((e) => e && CRM_LIVE_STATES.includes(e.state)).sort((a, b) => a.id - b.id);
}

// ── Round 3: Workload (plan §2.5, G8) ──
// The Project Manager pool (Q49, Q54): an active staff account of the company whose EXPLICIT template is
// staff_oversight (written by the roster). Never signoffMonthlyClosing, which also admits the Operations Manager
// and the Managing Partner.
export function crmPmEligible(account, companyId) {
  return Boolean(account) && account.status === "active" && account.roleKey !== "client"
    && String(account.roleTemplateKey || "").trim() === "staff_oversight" && sameCompany(account, companyId);
}
// The account's email as an Odoo `=ilike` pattern: trimmed, lower-cased, with \ % _ escaped. null when the
// account has no email ("no_email"). The route re-checks the login exactly; there is never a name fallback.
export function crmLoginPattern(email) {
  const value = String(email ?? "").trim().toLowerCase();
  return value ? value.replace(/([\\%_])/g, "\\$1") : null;
}
const odooLabel = (v) => (Array.isArray(v) ? String(v[1] ?? "") : typeof v === "string" ? v : "");
const odooRef = (v) => (Array.isArray(v) && Number.isSafeInteger(Number(v[0])) ? Number(v[0]) : null);
// Q53: open = not in state 1_done/1_canceled and not on a done-looking stage (the staff KPI's predicate). With
// `companyId`, the task must also belong to that company.
export function crmTaskIsOpen(task, companyId = null) {
  if (!task || typeof task !== "object") return false;
  if (["1_done", "1_canceled"].includes(task.state)) return false;
  if (/done|closed|complete|cancel/i.test(odooLabel(task.stage_id))) return false;
  return companyId === null || odooRef(task.company_id) === companyId;
}
// uid -> { openTasks, dueByMonthEnd, overdue, ownedProjects } from rows that WERE read (a count of 0 means the
// read returned nothing; an unread person gets null counts from the route, never these zeros). A task counts for
// each of its assignees. Overdue: the deadline (first 10 characters) is before today. Due by month end: from today
// to the last day of today's month (so the two never overlap). ownedProjects is null unless `projects` is given.
export function crmWorkloadCounts({ tasks, projects = null, uids, today, companyId = null } = {}) {
  const day = String(today ?? "").slice(0, 10);
  const monthEnd = monthEndOf(day) ?? "";
  const out = {};
  for (const uid of Array.isArray(uids) ? uids : []) out[uid] = { openTasks: 0, dueByMonthEnd: 0, overdue: 0, ownedProjects: Array.isArray(projects) ? 0 : null };
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!crmTaskIsOpen(task, companyId)) continue;
    const deadline = typeof task.date_deadline === "string" ? task.date_deadline.slice(0, 10) : "";
    for (const uid of new Set((Array.isArray(task.user_ids) ? task.user_ids : []).map(Number))) {
      const row = out[uid];
      if (!row) continue;
      row.openTasks += 1;
      if (deadline && day && deadline < day) row.overdue += 1;
      else if (deadline && day && deadline <= monthEnd) row.dueByMonthEnd += 1;
    }
  }
  for (const project of Array.isArray(projects) ? projects : []) {
    if (companyId !== null && odooRef(project?.company_id) !== companyId) continue;
    const row = out[odooRef(project?.user_id)];
    if (row) row.ownedProjects += 1;
  }
  return out;
}

// ── Round 4b: the handover record (plan r4 §2.6) ────────────────────────────────────────────────────
// Keys are only ever ADDED to `handover` (the loader checks its state alone, core engagementShapeProblem), and no
// state is added: "interrupted" is derived here, never written.
//   handover = { state, queuedAt, queuedByAccountId, queuedBy,
//     projectManagerAccountId|null, assignedByAccountId|null, assignedAt|null,
//     partnerChoice: {linkId}|{create:true, confirmNear?:true}|{stored:true}|null,
//     odooPartnerId|null, deliveryEngagementId|null, odooProjectId|null,
//     intent: null|{ attemptId, step:"creating_partner"|"creating_project", at },   written BEFORE its Odoo create
//     attempts: [{ attemptId, bootId, at, byAccountId, projectManagerAccountId, confirmNear, step, result, code, endedAt }],
//     outcome: null|{ code, message, step, tasks, projectExists, retrySafe, skippedAssignees, candidates?, notified, at } }
export const CRM_HANDOVER_CLAIMABLE = Object.freeze(["queued", "refused", "failed", "interrupted"]);
const CRM_HANDOVER_TERM_EDITABLE_STATES = Object.freeze(["queued", "refused", "failed"]);
const CRM_HANDOVER_RETRYABLE_STATES = Object.freeze(["refused", "failed", "interrupted"]);
// A code that says only that Odoo could not be asked: always "failed" and retry-safe, never "refused".
export const CRM_HANDOVER_TRANSIENT_CODES = Object.freeze(["ODOO_UNAVAILABLE"]);
export const CRM_HANDOVER_ATTEMPTS_KEPT = 20;
const isSet = (v) => v !== null && v !== undefined;

// Has this handover recorded a delivery row or an Odoo project? From then on it is never "refused", its term is
// fixed, and Lost and W4 refuse it until it finishes.
export function crmHandoverDelivered(h) {
  return isPlainObject(h) && (isSet(h.deliveryEngagementId) || isSet(h.odooProjectId));
}
// W3's term rule: queued, refused or failed, with nothing delivered.
export function crmHandoverTermEditable(h) {
  return isPlainObject(h) && CRM_HANDOVER_TERM_EDITABLE_STATES.includes(h.state) && !crmHandoverDelivered(h);
}
// The state a refusal is recorded as: "refused" means no delivery row and no project exists for this engagement.
// A refusal after a delivery row is on record is stored as "failed" with the refusal's code.
export function crmHandoverRefusalState(h, code) {
  return !crmHandoverDelivered(h) && !CRM_HANDOVER_TRANSIENT_CODES.includes(code) ? "refused" : "failed";
}

// The handover as the queue and the engagement list show it. A stored "in_progress" whose last attempt was not
// started by this boot (`bootId`) is shown as "interrupted", and can be claimed again.
export function crmHandoverView(handover, bootId) {
  if (!isPlainObject(handover)) return null;
  const list = Array.isArray(handover.attempts) ? handover.attempts.filter(isPlainObject) : [];
  const last = list.length ? list[list.length - 1] : null;
  const running = handover.state === "in_progress" && last !== null && typeof bootId === "string" && bootId !== "" && last.bootId === bootId;
  const state = handover.state === "in_progress" && !running ? "interrupted" : handover.state;
  const outcome = isPlainObject(handover.outcome) ? handover.outcome : null;
  return {
    ...handover,
    state,
    step: state === "in_progress" ? (last.step ?? null) : (outcome?.step ?? null),
    attempts: list.length,
    lastAttempt: last ? { ...last } : null,
    waitingForSwitch: handover.state === "queued" && outcome?.code === "ODOO_WRITES_OFF",
    retryable: CRM_HANDOVER_RETRYABLE_STATES.includes(state),
    termEditable: crmHandoverTermEditable(handover),
    delivered: crmHandoverDelivered(handover),
  };
}

// Route 13's claim decision (plan r4 §2.7 step 3), after the company and version checks. `client` is the
// engagement's CRM client; `projectOnRecord` is true once the handover or its delivery row holds an Odoo project.
// Answers a refusal, { ok:true, already:true } for a finished handover, or
//   { ok:true, already:false, mode:"stored"|"link"|"create", partnerId|null, partnerChoice, projectManagerAccountId,
//     confirmNear, state (the derived state being claimed) }.
// The partner MODE comes from the stored client, never from the body.
export function decideHandoverClaim({ engagement: e, client, body, bootId, projectOnRecord = false } = {}) {
  if (!isPlainObject(e) || !CRM_LIVE_STATES.includes(e.state)) return refuse(409, "ENGAGEMENT_STATE");
  const h = isPlainObject(e.handover) ? e.handover : null;
  if (!h) return refuse(409, "ENGAGEMENT_STATE");
  if (CRM_HANDOVER_DONE_STATES.includes(h.state)) return { ok: true, already: true, status: 200 };
  const view = crmHandoverView(h, bootId);
  if (view.state === "in_progress") return refuse(409, "HANDOVER_IN_PROGRESS");
  if (!CRM_HANDOVER_CLAIMABLE.includes(view.state)) return refuse(409, "ENGAGEMENT_STATE");
  const b = isPlainObject(body) ? body : {};
  const pmId = b.projectManagerAccountId;
  if (!positiveId(pmId)) return refuse(400, "FIELD_INVALID");
  // partner?: { linkId: posInt } | { create: true } | { create: true, confirmNear: true }. confirmNear is true when
  // present, and only with create.
  let choice = null;
  if (isSet(b.partner)) {
    const p = b.partner;
    if (hasExactKeys(p, ["linkId"]) && positiveId(p.linkId)) choice = { linkId: p.linkId };
    else if (hasExactKeys(p, ["create"]) && p.create === true) choice = { create: true, confirmNear: false };
    else if (hasExactKeys(p, ["create", "confirmNear"]) && p.create === true && p.confirmNear === true) choice = { create: true, confirmNear: true };
    else return refuse(400, "FIELD_INVALID");
  }
  if (!isPlainObject(client) || client.id !== e.clientId) return refuse(400, "CLIENT_INVALID");
  let mode; let partnerId = null; let partnerChoice;
  if (positiveId(client.odooPartnerId)) {
    if (choice && choice.linkId !== client.odooPartnerId) return refuse(400, "PARTNER_MISMATCH");
    mode = "stored"; partnerId = client.odooPartnerId; partnerChoice = { stored: true };
  } else if (!choice) {
    return refuse(400, "PARTNER_REQUIRED");
  } else if (choice.linkId) {
    mode = "link"; partnerId = choice.linkId; partnerChoice = { linkId: choice.linkId };
  } else {
    mode = "create"; partnerChoice = choice.confirmNear ? { create: true, confirmNear: true } : { create: true };
  }
  // Before a project exists the PM may change (the runner re-points the delivery row); after, it is fixed.
  if (projectOnRecord && pmId !== h.projectManagerAccountId) return refuse(409, "PM_LOCKED");
  return { ok: true, already: false, mode, partnerId, partnerChoice, projectManagerAccountId: pmId,
    confirmNear: mode === "create" && choice.confirmNear === true, state: view.state };
}

// Can this Odoo partner be the CRM client's contact in `companyId`? The rule of POST /clients: an active client
// company of this company, not one of the firm's own company partners (`firmIds`: a Set or list of ids; null when
// not checked), and not linked to another CRM client (`linkedClientId`: that client's id, or null). Answers the
// refusal code, or null.
export function crmPartnerLinkProblem(partner, companyId, firmIds = null, linkedClientId = null) {
  const id = Number(partner?.id);
  if (!isPlainObject(partner) || !positiveId(id)) return "PARTNER_INVALID";
  const firm = firmIds instanceof Set ? firmIds : Array.isArray(firmIds) ? new Set(firmIds.map(Number)) : null;
  if (firm && firm.has(id)) return "PARTNER_INVALID";
  if (partner.is_company !== true) return "PARTNER_NOT_A_COMPANY";
  if (odooRef(partner.company_id) === null || odooRef(partner.company_id) !== Number(companyId)) return "PARTNER_WRONG_COMPANY";
  if (partner.active === false) return "PARTNER_ARCHIVED";
  if (isSet(linkedClientId)) return "PARTNER_ALREADY_LINKED";
  return null;
}

// The markers the handover leaves in Odoo, so a create that committed in Odoo and then errored is found again (by
// the marker, never by a name). Both end in "]]", so client:1]] never matches client:12]]. null for a bad id.
export function crmPartnerMarker(clientId) {
  const id = Number(clientId);
  return positiveId(id) ? `[[KZCRM|client:${id}]]` : null;
}
export function crmProjectMarker(engId, deliveryId) {
  const e = Number(engId); const d = Number(deliveryId);
  return positiveId(e) && positiveId(d) ? `[[KZCRM|eng:${e}|delivery:${d}]]` : null;
}

// The CRM delivery row (plan r4 §2.2 C10), for the shared project creator. It has NO leadId key: every lead-keyed
// filter of the Odoo CRM path skips it. `pmUid` is the Project Manager's Odoo user; `partnerId` the client's Odoo
// contact; `template` the service template (its exact name is the row's service).
export function crmDeliveryRowFields({ engagement: e, client, template, pmAccount, pmUid, partnerId, deliveryId, now } = {}) {
  const recurring = e?.sale?.type === "recurring";
  const dates = engagementTermDates(e);
  const row = {
    id: deliveryId, origin: "crm", crmEngagementId: e.id, clientName: String(client?.name ?? ""), clientId: partnerId,
    service: String(template?.name ?? ""), templateId: e.templateId, managerId: pmUid,
    projectManagerAccountId: Number(pmAccount?.id), companyId: e.companyId,
    type: recurring ? "retainer" : "one_time", cadence: "monthly",
    termStart: recurring ? e.term.start : null, durationMonths: recurring ? e.term.months : null, durationConfirmed: true,
    closingOffsetDays: 7, projectId: null, generatedPeriods: [], status: "pending", createdAt: stampOf(now), lastRun: null,
    projectMarker: crmProjectMarker(e.id, deliveryId),
  };
  if (!recurring) { row.startDate = dates.termStart; row.endDate = dates.termEnd; }
  return row;
}

// ── Round 8: the delivery row after the handover ──────────────────────────────────────────────────────
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
function ymPlus(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}
// A stored id as a number, or null (the app's asPositiveId: a digit string counts).
const rowIdOf = (v) => { const n = typeof v === "string" && v !== "" ? Number(v) : v; return positiveId(n) ? n : null; };
// Does a delivery row have a closing in `month`? server/index.js engagementPeriods' rule for a monthly row (agreed
// with the closings lane): a one-time row never does; no termStart, none; else from termStart's month, open-ended
// when `ongoing`, otherwise for durationMonths months (clamped to 1-120 as there). Never startDate/endDate.
function crmRowCoversMonth(row, month) {
  if (row.type === "one_time" || !row.termStart) return false;
  const start = String(`${row.termStart}-01`).slice(0, 7);
  if (!YM.test(start) || start > month) return false;
  if (row.ongoing) return true;
  return month <= ymPlus(start, Math.max(1, Math.min(120, Number(row.durationMonths) || 1)) - 1);
}
// Who a CRM client's closing for `month` ("YYYY-MM") goes to: the Project Manager of the ONE CRM delivery row of this
// Odoo partner and company (not retired, not cancelled) that covers the month. null when none covers it, when more
// than one does (never a guess), or when that account is missing, not active or of another company: the caller then
// falls back to the Administrator. `name` is the account's stored name.
export function crmPmForClosing({ deliveryRows, accounts, companyId, partnerId, month } = {}) {
  if (!positiveId(companyId) || !positiveId(partnerId) || typeof month !== "string" || !YM.test(month)) return null;
  const covering = (Array.isArray(deliveryRows) ? deliveryRows : []).filter((row) => isPlainObject(row) && row.origin === "crm"
    && row.clientId === partnerId && row.companyId === companyId && !isSet(row.retired) && row.status !== "cancelled"
    && crmRowCoversMonth(row, month));
  if (covering.length !== 1) return null;
  const pmId = rowIdOf(covering[0].projectManagerAccountId);
  const account = pmId === null ? null : (Array.isArray(accounts) ? accounts : []).find((a) => isPlainObject(a) && Number(a.id) === pmId) || null;
  if (!account || account.status !== "active" || !sameCompany(account, companyId)) return null;
  return { accountId: pmId, name: String(account.name ?? "") };
}
// Is a CRM delivery row's Odoo project still there? ONE read through the CRM's read-only wrapper
// `odoo(model, method, args, kwargs)`, with active_test off so an archived project is seen. present: found and active;
// archived: found and inactive; missing: not returned (Odoo's read drops a record that no longer exists); unreadable:
// the read threw or answered something else, or the row names no project. Nothing is concluded from unreadable.
export async function crmDeliveryProjectState({ odoo, projectId } = {}) {
  const id = rowIdOf(projectId);
  if (id === null) return { state: "unreadable", projectId: projectId ?? null, detail: "The row names no Odoo project." };
  if (typeof odoo !== "function") return { state: "unreadable", projectId: id, detail: "No Odoo reader was given." };
  let rows;
  try {
    rows = await odoo("project.project", "read", [[id]], { fields: ["id", "active"], context: { active_test: false } });
  } catch (error) {
    return { state: "unreadable", projectId: id, detail: String(error?.message || error) };
  }
  if (!Array.isArray(rows)) return { state: "unreadable", projectId: id, detail: "The read did not answer a list." };
  const found = rows.find((r) => isPlainObject(r) && Number(r.id) === id);
  if (!found) return { state: "missing", projectId: id };
  if (found.active === true) return { state: "present", projectId: id };
  if (found.active === false) return { state: "archived", projectId: id };
  return { state: "unreadable", projectId: id, detail: "The project's active flag was not read." };
}
const CRM_STALE_PROJECT_STATES = Object.freeze(["missing", "archived"]);
// The Administrator's retire of a CRM delivery row whose Odoo project is missing or archived. `projectState` is
// crmDeliveryProjectState's answer (or its state alone); an answer about another project is not about this row.
// A copy of the row, "completed" and stamped `retired`; every other key as it was. Pure: the input is never changed.
export function crmRetireDeliveryRow({ row, projectState, byAccountId, reason, now } = {}) {
  if (!isPlainObject(row) || row.origin !== "crm") return refuse(409, "NOT_A_CRM_ROW");
  if (isSet(row.retired)) return refuse(409, "ROW_ALREADY_RETIRED");
  const checked = isPlainObject(projectState) ? projectState : { state: projectState, projectId: row.projectId };
  if (checked.state === "unreadable") return refuse(409, "PROJECT_UNREADABLE");
  if (!CRM_STALE_PROJECT_STATES.includes(checked.state) || rowIdOf(checked.projectId) !== rowIdOf(row.projectId)) return refuse(409, "ROW_NOT_STALE");
  const retired = { at: stampOf(now), byAccountId: byAccountId ?? null, reason: typeof reason === "string" ? reason : null,
    statusBefore: row.status ?? null, projectId: row.projectId ?? null, projectState: checked.state };
  return { ok: true, row: { ...row, status: "completed", retired } };
}
// handover.deliveryCheck on the CRM engagement: code "PROJECT_MISSING" | "PROJECT_ARCHIVED" | "RETIRED". An ADDED
// handover key: the loader checks handover.state alone, so an older build keeps it.
export function crmDeliveryCheckRecord({ code, projectId, deliveryEngagementId, at } = {}) {
  return { code, projectId: projectId ?? null, deliveryEngagementId: deliveryEngagementId ?? null, at: stampOf(at) };
}

// ── Odoo: the CRM only reads (audit of round 1a, "the weakest property") ───────────────────────────
// Every CRM read of Odoo goes through ONE wrapper in server/index.js (crmOdoo), which asks this function
// before anything reaches the network: a create, write or unlink from that wrapper is refused, loudly, whatever
// route makes it. Round 4b's handover writes do NOT go through it: they go through crmOdooWrite, behind the
// operator's switch, and every Odoo call made while a CRM scope is open is judged by crmOdooScopeDecision below.
export const CRM_ODOO_READ_METHODS = Object.freeze(["search_read", "read"]);
export function crmOdooMethodAllowed(method) {
  return typeof method === "string" && CRM_ODOO_READ_METHODS.includes(method);
}

// ── Round 4b: the ONE CRM write gate (plan r4 §2.4) ────────────────────────────────────────────────
// server/index.js asks crmOdooScopeDecision inside executeOdoo for every Odoo call made while a CRM scope is open
// (the handover's attempt, or a CRM delivery row's /materialize and monthly run), and refuses the call before the
// network when it answers { ok:false }. The core writes projects, stages, milestones and tasks by calling
// executeOdoo directly, so the gate sits there, not in a wrapper. The only model and method pairs a scope may
// write: anything else (every write, message_post, crm.*, ir.attachment, res.users) is refused.
export const CRM_ODOO_WRITE_CALLS = Object.freeze({
  "res.partner": Object.freeze(["create"]),
  "project.project": Object.freeze(["create", "unlink"]),
  "project.milestone": Object.freeze(["create"]),
  "project.task.type": Object.freeze(["create"]),
  "project.task": Object.freeze(["create"]),
});
const CRM_ODOO_SCOPE_READS = Object.freeze(["search_read", "read", "search", "search_count", "fields_get"]);
const scopeId = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const sameScopeId = (value, expected) => scopeId(value) !== null && scopeId(value) === scopeId(Number(expected));
const scopeRefused = (code, reason) => ({ ok: false, code, reason });
// scope: { companyId, partnerId, pmUid, partnerMarker, projectMarker, allowPartnerCreate, allowProjectCreate,
//   deliveryEngagementId, projectId, createdProjectIds?, created?: { partner, project } }.
export function crmOdooScopeDecision(scope, { model, method, args, switchOn } = {}) {
  if (typeof method === "string" && CRM_ODOO_SCOPE_READS.includes(method)) return { ok: true };
  const call = `${String(model)}.${String(method)}`;
  if (switchOn !== true) return scopeRefused("WRITES_OFF", `CRM handover Odoo writes are off; ${call} was refused.`);
  const methods = typeof model === "string" && Object.prototype.hasOwnProperty.call(CRM_ODOO_WRITE_CALLS, model) ? CRM_ODOO_WRITE_CALLS[model] : null;
  if (!methods || !methods.includes(method)) return scopeRefused("CALL_NOT_ALLOWED", `A CRM scope may not call ${call}.`);
  if (!isPlainObject(scope)) return scopeRefused("NO_SCOPE", `${call} was refused: no CRM scope is open.`);
  const created = isPlainObject(scope.created) ? scope.created : {};
  if (method === "unlink") {
    // Only the checkpoint rollback of the project this scope created (ensureEngagementProject).
    const ids = Array.isArray(args) && args.length === 1 && Array.isArray(args[0]) && args[0].length === 1 ? args[0] : null;
    const createdIds = Array.isArray(scope.createdProjectIds) ? scope.createdProjectIds : [];
    if (!ids || scopeId(ids[0]) === null || !createdIds.includes(ids[0])) return scopeRefused("UNLINK_NOT_ALLOWED", `${call} may remove only a project this scope created.`);
    return { ok: true };
  }
  // Every create: exactly one plain values object.
  const values = Array.isArray(args) && args.length === 1 && isPlainObject(args[0]) ? args[0] : null;
  if (!values) return scopeRefused("ARGS_INVALID", `${call} must carry exactly one values object.`);
  if (model === "res.partner") {
    if (scope.allowPartnerCreate !== true) return scopeRefused("PARTNER_CREATE_NOT_ALLOWED", "This scope may not create an Odoo contact.");
    if ((Number(created.partner) || 0) > 0) return scopeRefused("PARTNER_ALREADY_CREATED", "This scope already created an Odoo contact.");
    if (values.is_company !== true) return scopeRefused("PARTNER_VALUES", "A CRM contact is created as a company.");
    if (!sameScopeId(values.company_id, scope.companyId)) return scopeRefused("PARTNER_VALUES", "A CRM contact is created in the engagement's company.");
    if (typeof scope.partnerMarker !== "string" || !scope.partnerMarker.length || values.comment !== scope.partnerMarker) return scopeRefused("PARTNER_MARKER", "A CRM contact carries this client's marker.");
    if (has(values, "parent_id") && values.parent_id !== false) return scopeRefused("PARTNER_VALUES", "A CRM contact has no parent.");
    return { ok: true };
  }
  if (model === "project.project") {
    if (scope.allowProjectCreate !== true) return scopeRefused("PROJECT_CREATE_NOT_ALLOWED", "This scope may not create an Odoo project.");
    if ((Number(created.project) || 0) > 0) return scopeRefused("PROJECT_ALREADY_CREATED", "This scope already created an Odoo project.");
    if (!sameScopeId(values.company_id, scope.companyId) || !sameScopeId(values.partner_id, scope.partnerId) || !sameScopeId(values.user_id, scope.pmUid)) {
      return scopeRefused("PROJECT_VALUES", "A CRM project is created with the engagement's company, client and Project Manager.");
    }
    // A null marker refuses the create; it never passes it.
    if (typeof scope.projectMarker !== "string" || !scope.projectMarker.length || typeof values.description !== "string"
      || !values.description.includes(scope.projectMarker)) return scopeRefused("PROJECT_MARKER", "A CRM project carries its handover's marker.");
    return { ok: true };
  }
  if (model === "project.task.type") {
    const link = values.project_ids;
    const ok = Array.isArray(link) && link.length === 1 && Array.isArray(link[0]) && link[0].length === 2 && link[0][0] === 4
      && scopeId(link[0][1]) !== null && sameScopeId(link[0][1], scope.projectId);
    return ok ? { ok: true } : scopeRefused("WRONG_PROJECT", "A CRM task stage is created only in the scope's project.");
  }
  // project.milestone and project.task
  return sameScopeId(values.project_id, scope.projectId) ? { ok: true }
    : scopeRefused("WRONG_PROJECT", `${call} is allowed only in the scope's project.`);
}
// After a create the gate allowed has succeeded: the scope learns what it made (index.js calls this inside
// executeOdoo, with the call's result).
export function crmOdooScopeRecord(scope, { model, method, result } = {}) {
  if (!isPlainObject(scope)) return;
  if (!isPlainObject(scope.created)) scope.created = { partner: 0, project: 0 };
  if (!Array.isArray(scope.createdProjectIds)) scope.createdProjectIds = [];
  const id = Number(result);
  if (model === "project.project" && method === "create" && scopeId(id) !== null) {
    scope.projectId = id;
    scope.createdProjectIds.push(id);
    scope.created.project = (Number(scope.created.project) || 0) + 1;
  } else if (model === "project.project" && method === "unlink") {
    // Only the project this scope created can have been removed (the decision allows nothing else): it cannot be
    // removed twice, and nothing more is made in it. The count stays, so no second project is created either.
    scope.createdProjectIds = scope.createdProjectIds.filter((pid) => pid !== scope.projectId);
    scope.projectId = null;
  } else if (model === "res.partner" && method === "create" && scopeId(id) !== null) {
    scope.partnerId = id;
    scope.created.partner = (Number(scope.created.partner) || 0) + 1;
  }
}

// ── Company (contract 1.4) ─────────────────────────────────────────────────────────────────────────
// requested: the companyId named by the request (query or body), or undefined.
// pair: [kozmanId, benchmarkId] from the host, or null when not configured.
export function resolveCrmCompany({ isAdmin, accountCompanyId, requested, pair }) {
  const named = requested === undefined || requested === null || requested === "" ? null : Number(requested);
  if (isAdmin) {
    if (!pair) return { ok: false, status: 503, code: "COMPANY_PAIR_UNCONFIGURED" };
    if (named === null) return { ok: false, status: 400, code: "COMPANY_REQUIRED" };
    if (!pair.includes(named)) return { ok: false, status: 400, code: "COMPANY_UNKNOWN" };
    return { ok: true, companyId: named };
  }
  const own = Number(accountCompanyId);
  if (!Number.isSafeInteger(own) || own <= 0) return { ok: false, status: 403, code: "NO_COMPANY" };
  if (named !== null && named !== own) return { ok: false, status: 403, code: "COMPANY_MISMATCH" };
  return { ok: true, companyId: own };
}

export function configuredCompanyPair(env) {
  const read = (name) => {
    const raw = env[name];
    if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw)) return null;
    const v = Number(raw);
    return Number.isSafeInteger(v) ? v : null;
  };
  const a = read("UID1723_KOZMAN_COMPANY_ID"); const b = read("UID1723_BENCHMARK_COMPANY_ID");
  return a && b && a !== b ? [a, b] : null;
}
