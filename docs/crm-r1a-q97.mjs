// NEW CRM, ROUND 1a — THE SECOND FIX ROUND (Q97), GRADED. Contract: docs/branches/t1-new-crm-r1a.md §12.1.
// Written before the code and run on the base first. Every non-ASCII string is built from code points, so no
// editor or shell can re-encode it.
//
// Classes:
//   BOUND     §12.1.1  the name key is at most CRM_KEY_MAX, the store writer's field bound (the audit's brick)
//   KEY       §12.1.2  Arabic spelling variants fold to one key; a name with no letter or digit is refused
//   SEARCH    §12.1.2  the Odoo partner search narrows by the name as typed (marks removed, no letter folded)
//   SCRIPT    Q98      names in different alphabets are never similar, look-alike letters included (no warning)
//   ROLLOUT   §12.1.4  CRM_ROLLOUT opens the CRM only when exactly "all"
//   CAPS      §12.1.5  CRM keys granted by position survive a role-row save
//   PIN                the key's definition, fingerprinted on a fixed corpus
//   RUN                identity and run health
//
// SAFETY: Odoo is a loopback mock this file owns (asserted by the shared check before every boot). No .env is
// read (DOTENV_CONFIG_PATH points at a file that does not exist). Proxies are removed. Ports come from the OS,
// are checked to be silent before each boot, and every boot must then accept THIS run's sign-in: the password
// is made fresh for each run and never printed, so a foreign server - including another run of this file -
// cannot answer as ours.
//
// Env:  CRM_APP (default: the repo root holding this file), CRM_TMP (scratch parent), CRM_OUT (rows as JSON),
//       CRM_KEEP=1 (keep the scratch directory).
// Exit: 0 every row passes · 1 some row fails · 2 could not look.
//
// THE ROLE SPLIT, REBASED ONTO THE CRM (fix M6, 2026-09-24). The role split refuses a save of a legacy row that is
// not yet stamped v1 while accounts on other templates resolve through it (409 ROLE_ROW_SHARED). The fixture's
// operations row is such a row: #4 and #11 are crm_executive, #7 is operations_manager. So phase C, which saved
// that unstamped row, got 409, and the stamped-row survival path was never exercised over HTTP.
//   - Phase C now seeds the operations row stamped v1, as the live row is after one save on main, and saves it
//     with nothing changed. Its setup row grades the row on disk: still v1, same actions.
//   - A new CAPS row in phase A (the unstamped fixture) saves that unstamped shared row and expects 409
//     ROLE_ROW_SHARED naming exactly #4 and #11, with roles.json byte-identical.
//   - No boot inherits ROLE_SPLIT_* from the shell (added to the removed prefixes), so no run can apply a split.
// PREDICTIONS, written before the first run of these rows:
//   change tree (the role split on a23a03c):  every row passes, the two above included.
//   base tree (a23a03c, no role split):       the setup row passes (main stamps v1 with the same actions); the
//                                             409 row FAILS (main has no ROLE_ROW_SHARED: 200, and the row is
//                                             rewritten); every other row passes as before.
//   mutant q97-position-grant (docs/crm-r1a-mutants.mjs; the survival line deleted): CAPS goes red. By name:
//     the stamped crm_executive, brand_partnerships and business_operations cases, partnerships_operations on the
//     stamped coo row, legacy hr_head stamped, and phase C's "a Sr. Executive" row (none 403). The unstamped
//     control, the deny case, operations_manager, the ADD case, the other-capabilities case, the note text, the
//     setup row and the 409 row stay green.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const KEEP = process.env.CRM_KEEP === "1";
const cp = (...hex) => hex.map((h) => String.fromCodePoint(parseInt(h, 16))).join("");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── could-not-look plumbing ──────────────────────────────────────────────────────────────────────
let SCRATCH = null; let server = null; let mockServer = null; let exiting = false;
function finish(code) {
  if (exiting) return; exiting = true;
  try { if (server && !server.exited) server.proc.kill(); } catch {}
  try { mockServer?.close(); } catch {}
  if (SCRATCH) {
    if (KEEP) console.log(`scratch kept: ${SCRATCH}`);
    else { try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
  }
  process.exit(code);
}
function couldNotLook(msg, extra = "") { console.error(`COULD NOT LOOK: ${msg}`); if (extra) console.error(extra); finish(2); }
process.on("uncaughtException", (e) => couldNotLook(String(e?.stack || e)));
process.on("unhandledRejection", (e) => couldNotLook(String(e?.stack || e)));
if (!fs.existsSync(path.join(APP, "server", "index.js"))) couldNotLook(`no server/index.js under CRM_APP=${APP}`);

const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
// A port is silent when nothing accepts a connection on it.
const portSilent = (port) => new Promise((resolve) => {
  const c = net.connect({ host: "127.0.0.1", port }); let done = false;
  const end = (v) => { if (!done) { done = true; c.destroy(); resolve(v); } };
  c.once("connect", () => end(false)); c.once("error", () => end(true)); c.setTimeout(1000, () => end(true));
});

// ── the shipped modules (a harness imports the shipped function) ─────────────────────────────────
const core = await import(pathToFileURL(path.join(APP, "server", "crm-core.mjs")).href);
const model = await import(pathToFileURL(path.join(APP, "shared", "company-role-model.mjs")).href);
const vocab = await import(pathToFileURL(path.join(APP, "shared", "crm-vocabulary.mjs")).href);
const indexSource = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");

// ── rows ─────────────────────────────────────────────────────────────────────────────────────────
const rows = [];
const flat = (s) => String(s).replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t");
const cap = (s, n = 260) => { const t = flat(s); return t.length > n ? `${t.slice(0, n)}…` : t; };
function check(cls, name, want, got, note = "") {
  const w = typeof want === "string" ? want : JSON.stringify(want); const g = typeof got === "string" ? got : JSON.stringify(got);
  const ok = w === g; rows.push({ cls, name, want: w, got: g, ok, note });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${cls.padEnd(7)} ${name}  want=${cap(w)} got=${cap(g)}${note ? `  # ${cap(note, 200)}` : ""}`);
}
const key = (s) => core.normalizeClientName(s);
const show = (s) => `${JSON.stringify(s)} [${[...String(s)].map((c) => (c.codePointAt(0) > 127 ? `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}` : c)).join(" ")}]`;

// ══ PURE ROWS ═══════════════════════════════════════════════════════════════════════════════════
// ── KEY: Arabic spelling variants fold to one key (§12.1.2) ──
const S = {
  ahmedHamza: cp("0623", "062D", "0645", "062F") + " " + cp("0625", "0628", "0631", "0627", "0647", "064A", "0645"),
  ahmedPlain: cp("0627", "062D", "0645", "062F") + " " + cp("0627", "0628", "0631", "0627", "0647", "064A", "0645"),
  aminaMadda: cp("0622", "0645", "0646", "0629"),
  aminaPlain: cp("0627", "0645", "0646", "0647"),
  shirkaTa: cp("0634", "0631", "0643", "0629") + " " + cp("0627", "0644", "0646", "0648", "0631"),
  shirkaHa: cp("0634", "0631", "0643", "0647") + " " + cp("0627", "0644", "0646", "0648", "0631"),
  shirkaTatweel: cp("0634", "0640", "0631", "0643", "0629") + " " + cp("0627", "0644", "0646", "0648", "0631"),
  mohamedMarks: cp("0645", "064F", "062D", "064E", "0645", "0651", "064E", "062F"),
  mohamed: cp("0645", "062D", "0645", "062F"),
  mustafaMaqsura: cp("0645", "0635", "0637", "0641", "0649"),
  mustafaYa: cp("0645", "0635", "0637", "0641", "064A"),
  maktabiFa: cp("0645", "06A9", "062A", "0628", "06CC"),
  maktabiAr: cp("0645", "0643", "062A", "0628", "064A"),
  digitsArabicIndic: cp("0661", "0662", "0663"),
  digitsPersian: cp("06F1", "06F2", "06F3"),
  arabicIndicFive: cp("0665"),
  muassasaHamzaWaw: cp("0645", "0624", "0633", "0633", "0629"),
  muassasaWaw: cp("0645", "0648", "0633", "0633", "0629"),
  cafeComposed: "Caf" + cp("00E9") + " Deluxe",
  cafeDecomposed: "Cafe" + cp("0301") + " Deluxe",
};
const SAME = [
  ["hamza on and under alef, against bare alef", S.ahmedHamza, S.ahmedPlain],
  ["alef with madda and teh marbuta, against bare alef and heh", S.aminaMadda, S.aminaPlain],
  ["teh marbuta against heh", S.shirkaTa, S.shirkaHa],
  ["tatweel is removed", S.shirkaTatweel, S.shirkaTa],
  ["harakat are removed, not turned into spaces", S.mohamedMarks, S.mohamed],
  ["alef maqsura against yeh", S.mustafaMaqsura, S.mustafaYa],
  ["Persian keheh and Farsi yeh against kaf and yeh", S.maktabiFa, S.maktabiAr],
  ["Persian digits against Arabic-Indic digits", S.digitsPersian, S.digitsArabicIndic],
  ["Latin: a decomposed accent composes as before (control)", S.cafeDecomposed, S.cafeComposed],
];
for (const [name, a, b] of SAME) check("KEY", `${name}: ${show(a)} vs ${show(b)}`, "same key", key(a) === key(b) ? "same key" : `different: ${show(key(a))} / ${show(key(b))}`);
check("KEY", "harakat do not split the word (one token)", "1 token", `${key(S.mohamedMarks).split(" ").length} token${key(S.mohamedMarks).split(" ").length === 1 ? "" : "s"}`);
check("KEY", `hamza on waw is kept (not folded): ${show(S.muassasaHamzaWaw)} vs ${show(S.muassasaWaw)}`, "different keys",
  key(S.muassasaHamzaWaw) === key(S.muassasaWaw) ? "same key" : "different keys", "contract: hamza on waw or yeh is kept");
check("KEY", `a Persian digit is still Arabic script: ${show(S.digitsPersian)} vs "123" not similar`, "null",
  String(core.classifyClientMatch(key(S.digitsPersian), key("123"))), "§11.4 still keeps Arabic-Indic digits apart from 0-9");
check("KEY", `Arabic-Indic five against "5" (§11.4 control)`, "null", String(core.classifyClientMatch(key(S.arabicIndicFive), key("5"))));
// ── KEY: a name with no letter or digit is refused ──
const valid = (s) => { const r = core.validateClientName(s); return r.ok ? "ok" : `refused ${r.code || "(no code)"}`; };
for (const [label, s] of [["!!!", "!!!"], ["Arabic question marks", cp("061F", "061F", "061F")], ["dashes and dots", "- . -"]]) {
  check("KEY", `validateClientName refuses a name with no letter or digit: ${label}`, "refused NAME_INVALID", valid(s));
}
check("KEY", `control: "LLC" alone is a name (its key keeps the letters)`, "ok", valid("LLC"));
check("KEY", "NAME_INVALID's text says a letter or digit is needed", "A client name is 1 to 160 characters on one line, with at least one letter or digit.", String(vocab.CRM_ERRORS?.NAME_INVALID));

// ── BOUND: the key is at most the writer's field bound (§12.1.1) ──
const FDFA = (n) => cp("FDFA").repeat(n);
check("BOUND", "CRM_KEY_MAX is exported and equals 512", "512", String(core.CRM_KEY_MAX));
const writerBound = (indexSource.match(/const RECORD_FIELD_MAX = (\d+);/) || [])[1];
check("BOUND", "the store writer's RECORD_FIELD_MAX equals CRM_KEY_MAX", String(core.CRM_KEY_MAX), String(writerBound));
check("BOUND", "28 x U+FDFA: its key is 504 code points, and the name is valid", "504 ok", `${[...key(FDFA(28))].length} ${valid(FDFA(28))}`);
check("BOUND", "29 x U+FDFA: its key is 522 code points, and the name is refused", "522 refused NAME_KEY_TOO_LONG", `${[...key(FDFA(29))].length} ${valid(FDFA(29))}`);
check("BOUND", "NAME_KEY_TOO_LONG has its text in the vocabulary", "This name is too long once its combined characters are written out in full. Shorten it.", String(vocab.CRM_ERRORS?.NAME_KEY_TOO_LONG));

// ── SCRIPT: names in different alphabets are never similar, with no exception (the operator's answer to Q98) ──
// Letters that look alike across alphabets are NOT an exception: no near match, no warning.
const SCRIPT_PAIRS = [
  ["Cyrillic word that looks like Acme", cp("0410", "0441", "043C", "0435"), "acme", "null"],
  ["one Cyrillic letter inside Acme", "a" + cp("0441") + "me", "acme", "null"],
  ["Greek alpha-beta-beta against abb", cp("03B1", "03B2", "03B2"), "abb", "null"],
  ["Cyrillic Orion against Latin orion", cp("041E", "0440", "0438", "043E", "043D"), "orion", "null"],
  ["Arabic against Latin (nun against n)", cp("0646"), "n", "null"],
  ["Latin exact (control)", "acme", "acme", "exact"],
];
for (const [label, a, b, want] of SCRIPT_PAIRS) check("SCRIPT", `${label}: ${show(a)} vs ${show(b)}`, want, String(core.classifyClientMatch(key(a), key(b))));

// ── CAPS: position-granted CRM keys survive a row's v1 stamp (§12.1.5) ──
const ROLES_FIXTURE = [path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"),
  path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json")].find((p) => fs.existsSync(p));
if (!ROLES_FIXTURE) couldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
const LIVE_ROLES = JSON.parse(fs.readFileSync(ROLES_FIXTURE, "utf8"));
const stamped = (key) => LIVE_ROLES.map((r) => (r.key === key ? { ...r, capabilitySchemaVersion: 1 } : r));
const crmWord = (caps) => { const p = caps.includes("crmPipeline"); const f = caps.includes("crmFull"); return p && f ? "both" : p ? "crmPipeline" : f ? "crmFull" : "none"; };
const acct = (roleKey, roleTemplateKey, extra = {}) => ({ id: 99, roleKey, ...(roleTemplateKey ? { roleTemplateKey } : {}), capabilities: [], capabilityOverrides: { allow: [], deny: [] }, ...extra });
const CAP_CASES = [
  ["crm_executive on the operations row, the row stamped v1", acct("operations", "crm_executive"), stamped("operations"), "both"],
  ["brand_partnerships on the operations row, stamped", acct("operations", "brand_partnerships"), stamped("operations"), "both"],
  ["business_operations on the operations row, stamped", acct("operations", "business_operations"), stamped("operations"), "both"],
  ["control: crm_executive, row not stamped", acct("operations", "crm_executive"), LIVE_ROLES, "both"],
  ["a deny override still removes them (stamped row)", acct("operations", "crm_executive", { capabilityOverrides: { allow: [], deny: ["crmPipeline", "crmFull"] } }), stamped("operations"), "none"],
  ["operations_manager (no CRM in its template) gains nothing", acct("operations", "operations_manager"), stamped("operations"), "none"],
  ["partnerships_operations on the coo row, stamped", acct("coo", "partnerships_operations"), stamped("coo"), "both"],
  ["legacy hr_head (no template; mapped to partnerships_operations), stamped", acct("hr_head", null), stamped("hr_head"), "both"],
];
for (const [label, a, roles, want] of CAP_CASES) check("CAPS", label, want, crmWord(model.resolveCapabilities(a, roles)));
{
  const withCrm = LIVE_ROLES.map((r) => (r.key === "operations" ? { ...r, capabilitySchemaVersion: 1, actions: [...(r.actions || []), "crmPipeline"] } : r));
  check("CAPS", "a row can still ADD a key: operations_manager on a stamped row that lists crmPipeline", "crmPipeline", crmWord(model.resolveCapabilities(acct("operations", "operations_manager"), withCrm)));
}
{
  // Rounds 2-3: the CRM keys a position keeps are CRM_POSITION_KEYS (crmPipeline, crmFull, crmStartWork, crmSign, crmHandover).
  const other = model.resolveCapabilities(acct("operations", "crm_executive"), stamped("operations")).filter((k) => !model.CRM_POSITION_KEYS.includes(k)).sort();
  const rowOnly = [...new Set((LIVE_ROLES.find((r) => r.key === "operations")?.actions || []).filter((k) => model.CAPABILITY_KEYS.includes(k)))].sort();
  check("CAPS", "every other capability keeps today's rule: a stamped row's non-CRM keys are exactly its actions", JSON.stringify(rowOnly), JSON.stringify(other));
}
check("CAPS", "the Roles editor's note has its text in the vocabulary",
  "CRM positions hold these through their position, whatever this row says. To take them from one person, deny them in that person's capabilities on the Organisation page.",
  String(vocab.CRM_LABELS?.rolesPositionNote));

// ── PIN: the key's definition, fingerprinted ──
// A later change to normalizeClientName must re-pin this AND say how existing stores move (a stale stored key
// switches the CRM off at the next boot). The corpus mixes every rule the key applies.
const CORPUS = ["Harness Delta Mills L.L.C.", "Acme FZ-LLC", "  Acme   Ltd  ", "Nile & Delta Co.", "O'Brien's Ltd", "Acme LLC Holdings",
  S.ahmedHamza, S.aminaMadda, S.shirkaTatweel, S.mohamedMarks, S.mustafaMaqsura, S.maktabiFa, S.digitsPersian, S.muassasaHamzaWaw,
  S.cafeDecomposed, cp("FF21", "FF43", "FF4D", "FF45"), cp("1D400", "1D41C", "1D426", "1D41E") + " Inc.", "LLC", "!!!", FDFA(3)];
// Pinned on the second fix round's definition (§12.1.2). Round 1a's first definition gives b1157d17f612…842d5.
const PINNED = "aeadcbf0a2d68270ac9b22d49846a4b8d8a5fad484e0987160ebe50232286a1a";
const fingerprint = crypto.createHash("sha256").update(JSON.stringify(CORPUS.map(key))).digest("hex");
check("PIN", "the key definition's fingerprint on the fixed corpus", PINNED, fingerprint, "a change needs a re-pin and a stated migration of stored keys");

// ══ SERVER ROWS ═════════════════════════════════════════════════════════════════════════════════
SCRATCH = fs.mkdtempSync(path.join(process.env.CRM_TMP || os.tmpdir(), "kozman-crm-r1a-q97-"));
const RUN = crypto.randomBytes(4).toString("hex");
const PW = `CrmQ97-${crypto.randomBytes(9).toString("hex")}!`;   // never printed
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const PEOPLE = [
  { key: "admin", id: 1, name: `Q97 Administrator ${RUN}`, roleKey: "admin", position: "Administrator" },
  { key: "se", id: 4, name: "Q97 Senior Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "om", id: 7, name: "Q97 Operations Manager", roleKey: "operations", roleTemplateKey: "operations_manager", companyId: 1, position: "Operations Manager - Audit & Tax" },
  { key: "denied", id: 11, name: "Q97 Denied Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmPipeline", "crmFull"] },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}.${RUN}@crm-r1a-q97.example.test`;

// stampV1: row keys written with capabilitySchemaVersion 1 and their stored actions, as a save on main leaves them.
function writeFixture(dir, { stampV1 = [] } = {}) {
  const DATA = path.join(dir, "data"); const SESS = path.join(dir, "sessions");
  fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(SESS, { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(DATA, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
    id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: p.deny ? [...p.deny] : [] },
    status: "active", passwordHash: hash(PW), createdAt: now, invitedBy: "crm-r1a-q97 harness",
  })), null, 1));
  if (stampV1.length) {
    fs.writeFileSync(path.join(DATA, "roles.json"), JSON.stringify(LIVE_ROLES.map((r) => (stampV1.includes(r.key) ? { ...r, capabilitySchemaVersion: 1 } : r)), null, 2));
  } else fs.copyFileSync(ROLES_FIXTURE, path.join(DATA, "roles.json"));
  fs.writeFileSync(path.join(DATA, "account-sequence.json"), JSON.stringify({ highWater: 11 }, null, 1));
  fs.writeFileSync(path.join(DATA, "audit-log.json"), JSON.stringify([], null, 1));
  return { DATA, SESS };
}

// ── the loopback Odoo mock: res.partner / res.company, and a log of every name `ilike` it was asked ──
const PARTNERS = [
  { id: 9001, name: "Q97 Kozman Firm", is_company: true, active: true, company_id: [1, "Q97 Kozman Firm"] },
  { id: 7301, name: cp("0625", "0628", "0631", "0627", "0647", "064A", "0645") + " " + cp("0644", "0644", "062A", "062C", "0627", "0631", "0629"), is_company: true, active: true, company_id: [1, "Q97 Kozman Firm"] },
];
const mock = { ilike: [], calls: 0 };
function mockExecute(modelName, method, args, kwargs) {
  if (modelName === "res.company" && method === "search_read") return [{ id: 1, partner_id: [9001, "Q97 Kozman Firm"] }];
  if (modelName !== "res.partner") return method === "search_count" ? 0 : [];
  if (method === "search_read") {
    const domain = Array.isArray(args?.[0]) ? args[0] : [];
    const like = domain.find((l) => Array.isArray(l) && l[0] === "name" && l[1] === "ilike");
    if (like) mock.ilike.push(String(like[2]));
    const needle = like ? String(like[2]).toLowerCase() : "";
    return PARTNERS.filter((p) => p.active && (!needle || p.name.toLowerCase().includes(needle))).map((p) => ({ id: p.id, name: p.name, company_id: p.company_id, is_company: p.is_company }));
  }
  if (method === "read") { const ids = (args?.[0] || []).map(Number); return PARTNERS.filter((p) => ids.includes(p.id)); }
  return [];
}
mockServer = http.createServer((req, res) => {
  let raw = ""; req.on("data", (d) => (raw += d));
  req.on("end", () => {
    let payload; let id = 1;
    try {
      const { params, id: rid } = JSON.parse(raw || "{}"); id = rid ?? 1;
      if (params?.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , m, method, args = [], kwargs = {}] = params.args || [];
        mock.calls++; payload = { result: mockExecute(m, method, args, kwargs) };
      } else payload = { result: true };
    } catch { payload = { result: true }; }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
await new Promise((resolve) => { mockServer.once("error", (e) => couldNotLook(`mock listen failed (${e.code || e.message})`)); mockServer.listen(0, "127.0.0.1", resolve); });
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${mockServer.address().port}/q97`);

// ── server lifecycle, with the identity proof ──
let API_PORT = 0; let cookies = {};
function childEnv(extra, dirs) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(https?|all|no)_proxy$/i.test(k) || /^(CRM_|ODOO_|UID1723_|AZURE_|DATA_DIR|SESSION_DIR|API_PORT|PORT$|ADMIN_|ROLE_SPLIT_)/.test(k)) delete env[k];
  }
  Object.assign(env, {
    NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    DATA_DIR: dirs.DATA, SESSION_DIR: dirs.SESS, API_PORT: String(API_PORT), NODE_ENV: "development",
    TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
    ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://crm-r1a-q97.example.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback`,
    AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2",
  });
  for (const [k, v] of Object.entries(extra)) { if (v === undefined) delete env[k]; else env[k] = v; }
  if (new URL(env.ODOO_URL).hostname !== "127.0.0.1") couldNotLook("ODOO_URL is not loopback");
  if (fs.existsSync(path.join(APP, ".env"))) couldNotLook("a .env file is in the app root; stopping before boot");
  return env;
}
function httpReq(method, url, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const h = { ...headers, ...(text !== undefined ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) } : {}) };
    const req = http.request({ host: "127.0.0.1", port: API_PORT, method, path: url, headers: h, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const t = Buffer.concat(chunks).toString("utf8"); let json = null; try { json = JSON.parse(t); } catch {} resolve({ status: res.statusCode, headers: res.headers, text: t, json }); });
    });
    req.on("error", reject); req.setTimeout(30000, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (text !== undefined) req.write(text); req.end();
  });
}
async function signIn(k) {
  const r = await httpReq("POST", "/integrations/odoo/signin", {}, { email: email(BY[k]), password: PW });
  return { status: r.status, cookie: ([].concat(r.headers?.["set-cookie"] || [])[0] || "").split(";")[0] };
}
async function as(k) {
  if (!cookies[k]) { const s = await signIn(k); if (s.status !== 200 || !s.cookie) return null; cookies[k] = s.cookie; }
  return { Cookie: cookies[k] };
}
async function boot(label, extra = {}, dirs) {
  if (server) await stop();
  API_PORT = await freePort();
  if (!(await portSilent(API_PORT))) couldNotLook(`boot ${label}: port ${API_PORT} answers before our server starts`);
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: childEnv(extra, dirs), stdio: ["ignore", "pipe", "pipe"] });
  const h = { proc, logs: "", label, exited: false, exitCode: null };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (code) => { h.exited = true; h.exitCode = code; });
  server = h; cookies = {};
  const deadline = Date.now() + 60000; let up = false;
  while (!up && Date.now() < deadline && !h.exited) {
    try { const r = await httpReq("GET", "/integrations/odoo/me"); up = r.status === 401 || r.status === 200; } catch {}
    if (!up) await sleep(250);
  }
  const tail = () => h.logs.split(/\r?\n/).slice(-15).join("\n");
  if (!up || h.exited || /EADDRINUSE/.test(h.logs)) couldNotLook(`boot ${label}: our server did not come up on :${API_PORT}${h.exited ? ` (exit ${h.exitCode})` : ""}`, tail());
  // IS THIS OUR SERVER? It must accept this run's sign-in, and /me must name this run's Administrator.
  const s = await signIn("admin");
  if (s.status !== 200 || !s.cookie) couldNotLook(`boot ${label}: the server on :${API_PORT} does not hold this run's fixture (sign-in ${s.status})`, tail());
  cookies.admin = s.cookie;
  const me = await httpReq("GET", "/integrations/odoo/me", { Cookie: s.cookie });
  const meName = me.json?.account?.name ?? me.json?.name ?? me.json?.user?.name;
  if (me.status !== 200 || !String(JSON.stringify(me.json)).includes(BY.admin.name)) couldNotLook(`boot ${label}: /me on :${API_PORT} does not name this run's Administrator`, `got ${cap(me.text, 300)} (name ${meName})`);
  console.log(`  IDENTITY  boot ${label}: :${API_PORT} holds this run's fixture and names its Administrator (pid ${proc.pid})`);
  return h;
}
async function stop() {
  const h = server; server = null; if (!h || h.exited) return;
  h.proc.kill(); for (let i = 0; i < 80 && !h.exited; i++) await sleep(125);
  if (!h.exited) couldNotLook(`the server from boot ${h.label} did not exit`);
}
const readStore = (dirs) => { try { return JSON.parse(fs.readFileSync(path.join(dirs.DATA, "crm-records.json"), "utf8")); } catch { return null; } };
const storeBytes = (dirs) => { try { return fs.readFileSync(path.join(dirs.DATA, "crm-records.json"), "utf8"); } catch { return "(none)"; } };
const storeLine = (h) => (h.logs.match(/\[crm\] store=[^\r\n]*/) || ["(no store line)"])[0];
const created = (r) => (r.status === 201 ? r.json?.client : null);

// ── phase A: rollout admin; the Administrator creates and renames ──
const A = writeFixture(path.join(SCRATCH, "a"));
let h = await boot("A", {}, A);
const admin = await as("admin");
const create = (body) => httpReq("POST", "/integrations/crm/clients", admin, { companyId: 1, clientHandlerAccountId: BY.se.id, ...body });
{
  const before = storeBytes(A); const calls = mock.calls;
  const r = await create({ name: FDFA(29) });
  check("BOUND", "create 29 x U+FDFA: 400 NAME_KEY_TOO_LONG, nothing written, Odoo not called", "400 NAME_KEY_TOO_LONG same 0",
    `${r.status} ${r.json?.code} ${storeBytes(A) === before ? "same" : "changed"} ${mock.calls - calls}`);
  // The contract's text, written here: comparing with the vocabulary would pass on a tree that has neither.
  check("BOUND", "  ...its error is the contract's text", "This name is too long once its combined characters are written out in full. Shorten it.", String(r.json?.error));
}
let c28 = null;
{
  const r = await create({ name: FDFA(28), confirmNear: true });
  c28 = created(r);
  check("BOUND", "create 28 x U+FDFA: 201, and the stored key is exactly its 504-point key", "201 504 stored-equals-derived",
    `${r.status} ${c28 ? [...(readStore(A) || []).find((x) => x.id === c28.id)?.nameKey || ""].length : "-"} ${c28 && (readStore(A) || []).find((x) => x.id === c28.id)?.nameKey === key(FDFA(28)) ? "stored-equals-derived" : "differs"}`);
}
{
  const before = storeBytes(A);
  const r = c28 ? await httpReq("PATCH", `/integrations/crm/clients/${c28.id}`, admin, { version: c28.version, name: FDFA(29) }) : { status: "-", json: {} };
  check("BOUND", "rename to 29 x U+FDFA: 400 NAME_KEY_TOO_LONG, nothing written", "400 NAME_KEY_TOO_LONG same", `${r.status} ${r.json?.code} ${storeBytes(A) === before ? "same" : "changed"}`);
}
for (const [label, name] of [["!!!", "!!!"], ["Arabic question marks", cp("061F", "061F", "061F")]]) {
  const before = storeBytes(A);
  const r = await create({ name });
  check("KEY", `create "${label}": 400 NAME_INVALID, nothing written`, "400 NAME_INVALID same", `${r.status} ${r.json?.code} ${storeBytes(A) === before ? "same" : "changed"}`);
}
{
  const r1 = await create({ name: S.ahmedHamza + " " + cp("0644", "0644", "0635", "0646", "0627", "0639", "0629"), confirmNear: true });
  const before = storeBytes(A);
  const r2 = await create({ name: S.ahmedPlain + " " + cp("0644", "0644", "0635", "0646", "0627", "0639", "0647"), confirmNear: true });
  check("KEY", "the bare-alef, heh spelling of an existing hamza, teh-marbuta client: 409 DUPLICATE_CLIENT, nothing written",
    `201 409 DUPLICATE_CLIENT same`, `${r1.status} ${r2.status} ${r2.json?.code} ${storeBytes(A) === before ? "same" : "changed"}`);
}
{
  // Q98: a Cyrillic word that looks like an existing Latin client's is a different name. It is created without
  // confirmation, and no near-match warning is raised.
  const r1 = await create({ name: "Q97 Acme Holdings", confirmNear: true });
  const r2 = await create({ name: "Q97 " + cp("0410", "0441", "043C", "0435") + " Holdings" });
  check("SCRIPT", "a Cyrillic look-alike of an existing Latin client: created (201), no NEAR_MATCH, no confirmation needed",
    "201 201 -", `${r1.status} ${r2.status} ${r2.json?.code ?? "-"}`);
}
{
  // SEARCH: the Odoo `ilike` token is the name as typed. The partner is stored with hamza under the alef; the
  // query is typed the same way but with a tatweel. With marks and tatweel removed and no letter folded, the
  // token finds the partner; a token with the tatweel, or a folded one, would not.
  const typed = cp("0625", "0628", "0640", "0631", "0627", "0647", "064A", "0645") + " " + cp("0644", "0644", "062A", "062C", "0627", "0631", "0629");
  mock.ilike.length = 0;
  const r = await httpReq("GET", `/integrations/crm/clients/search?companyId=1&q=${encodeURIComponent(typed)}`, admin);
  const want = cp("0625", "0628", "0631", "0627", "0647", "064A", "0645");
  check("SEARCH", `the Odoo ilike token keeps the typed hamza and drops the tatweel: ${show(typed)}`, show(want), mock.ilike.length ? show(mock.ilike[0]) : "(no ilike)");
  check("SEARCH", "  ...and the partner stored with that spelling is found", "7301", (r.json?.odoo?.partners || []).map((p) => p.id).join(",") || `(none; ${r.status})`);
}
{
  // The role split (fix M6): this fixture's operations row is NOT stamped, and it is shared by #4 and #11
  // (crm_executive) and #7 (operations_manager, the row's own template). One save would change them differently,
  // so it is refused, naming the two on the other template, and nothing is written.
  const rolesPath = path.join(A.DATA, "roles.json");
  const before = fs.readFileSync(rolesPath, "utf8");
  const row = JSON.parse(before).find((r) => r.key === "operations");
  const put = await httpReq("PUT", "/integrations/odoo/roles/operations", admin, { actions: [...(row?.actions || [])], allowedPages: [...(row?.allowedPages || [])] });
  check("CAPS", "a save of the UNSTAMPED shared operations row: 409 ROLE_ROW_SHARED naming #4 and #11, roles.json unchanged",
    "409 ROLE_ROW_SHARED #4,#11 same", `${put.status} ${put.json?.code ?? "-"} ${(String(put.json?.error ?? "").match(/#\d+/g) || []).join(",") || "-"} ${fs.readFileSync(rolesPath, "utf8") === before ? "same" : "changed"}`);
}
// Restart with the 28-point client stored: the store must come back.
h = await boot("A-restart", {}, A);
check("BOUND", "after a restart the store is ready (the 504-point key was stored whole)", "ready", /\[crm\] store=ready/.test(storeLine(h)) ? "ready" : storeLine(h));

// ── phase R: CRM_ROLLOUT values ──
const R = writeFixture(path.join(SCRATCH, "r"));
const ROLLOUT_ALL = "[crm] rollout=all";
for (const value of ["all ", " all", "\tall", "all\r", "ALL", "All"]) {
  h = await boot(`R ${JSON.stringify(value)}`, { CRM_ROLLOUT: value }, R);
  const warn = `[crm] CRM_ROLLOUT ${JSON.stringify(value)} is not exactly "all": rollout=admin`;
  const se = await as("se");
  const me = se ? await httpReq("GET", "/integrations/odoo/me", se) : { json: null };
  const caps = me.json?.resolvedCapabilities || me.json?.account?.resolvedCapabilities || [];
  check("ROLLOUT", `CRM_ROLLOUT=${JSON.stringify(value)}: rollout=admin, a warning line, and no CRM key reaches a Sr. Executive`,
    "admin warned none", `${h.logs.includes(ROLLOUT_ALL) ? "all" : "admin"} ${h.logs.includes(warn) ? "warned" : "no-warning"} ${crmWord(caps)}`);
}
{
  h = await boot("R exact", { CRM_ROLLOUT: "all" }, R);
  const se = await as("se");
  const me = se ? await httpReq("GET", "/integrations/odoo/me", se) : { json: null };
  const caps = me.json?.resolvedCapabilities || me.json?.account?.resolvedCapabilities || [];
  check("ROLLOUT", `control: CRM_ROLLOUT="all" exactly: rollout=all, no warning, both keys reach a Sr. Executive`, "all no-warning both",
    `${h.logs.includes(ROLLOUT_ALL) ? "all" : "admin"} ${/is not exactly "all"/.test(h.logs) ? "warned" : "no-warning"} ${crmWord(caps)}`);
}

// ── phase C: rollout all; the shared operations row stamped v1, and one no-op save of it ──
// Seeded stamped, as the live row is after one save on main: an unstamped shared row is now refused (phase A).
const C = writeFixture(path.join(SCRATCH, "c"), { stampV1: ["operations"] });
h = await boot("C", { CRM_ROLLOUT: "all" }, C);
{
  const adm = await as("admin");
  const seeded = LIVE_ROLES.find((r) => r.key === "operations");
  // The boot drops names outside the tree's vocabulary from stored rows (UID 1528; since new CRM round 7 that
  // includes the retired addLead), so "its stored actions" are the seed less those names.
  const seededKnown = (seeded?.actions || []).filter((k) => model.CAPABILITY_KEYS.includes(k));
  const row = JSON.parse(fs.readFileSync(path.join(C.DATA, "roles.json"), "utf8")).find((r) => r.key === "operations");
  const put = await httpReq("PUT", "/integrations/odoo/roles/operations", adm, { actions: [...(row?.actions || [])], allowedPages: [...(row?.allowedPages || [])] });
  const after = JSON.parse(fs.readFileSync(path.join(C.DATA, "roles.json"), "utf8")).find((r) => r.key === "operations");
  check("CAPS", "setup: the operations row is seeded stamped v1; saved with nothing changed, it is still v1 with its stored actions", "200 v1 same-actions",
    `${put.status} v${after?.capabilitySchemaVersion ?? "-"} ${JSON.stringify(after?.actions) === JSON.stringify(seededKnown) ? "same-actions" : `actions ${JSON.stringify(after?.actions)}`}`);
  cookies = { admin: cookies.admin };
  for (const [k, want, label] of [["se", "both", "a Sr. Executive (crm_executive)"], ["om", "none", "the Operations Manager (no CRM in its template)"], ["denied", "none", "an executive with both keys denied"]]) {
    const hk = await as(k);
    const me = hk ? await httpReq("GET", "/integrations/odoo/me", hk) : { json: null };
    const caps = me.json?.resolvedCapabilities || me.json?.account?.resolvedCapabilities || [];
    const list = hk ? await httpReq("GET", "/integrations/crm/clients?companyId=1", hk) : { status: "-" };
    check("CAPS", `after the save, ${label}: CRM keys on /me, and the client list answers`, `${want} ${want === "none" ? 403 : 200}`, `${crmWord(caps)} ${list.status}`);
  }
}
await stop();

// ── RUN ──
const failed = rows.filter((r) => !r.ok);
const byClass = {};
for (const r of rows) { byClass[r.cls] = byClass[r.cls] || [0, 0]; byClass[r.cls][1]++; if (r.ok) byClass[r.cls][0]++; }
console.log(`\nROWS ${rows.length} PASS ${rows.length - failed.length} FAIL ${failed.length}`);
console.log(`CLASSES ${Object.entries(byClass).map(([k, [p, n]]) => `${k} ${p}/${n}`).join("  ")}`);
console.log(`APP=${APP}  node ${process.version}  run=${RUN}`);
if (process.env.CRM_OUT) fs.writeFileSync(process.env.CRM_OUT, JSON.stringify(rows, null, 1));
finish(failed.length ? 1 : 0);
