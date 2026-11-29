// LIVE READ-ONLY probe — certifies that real Odoo's `=ilike` and `=` operators behave the way EVERY
// harness on this project models them, and nothing else. This is the single assumption underneath the
// entire normaliser proof: the mocked `docs/*-matrix.mjs` suites, and the server's own
// odooUserIdForAccount / clientRosterRows lookups, all assume `=ilike` is
//
//     case-insensitive, `%` a wildcard (any run), `_` a single-char wildcard, `\` the escape,
//     and every other character literal — with `=` an exact, CASE-SENSITIVE match.
//
// No loopback mock can establish that; only real Odoo can. This probe asks it directly, read-only, by
// deriving a battery of patterns from records that already exist and comparing Odoo's own match results
// to the model in `modelMatch()`. If any single case disagrees, it exits non-zero and names the case.
//
// ── READ-ONLY, STRUCTURALLY ─────────────────────────────────────────────────────────────────────────
//   · Every model call funnels through rpc(), which calls assertReadOnly() BEFORE the HTTP call. A method
//     not on READ_ONLY_METHODS throws and never reaches the wire — create/write/unlink cannot be issued
//     even by a typo. The gate is a pure function so --selftest can prove it rejects a write offline.
//   · NO DEFAULT HOST. ODOO_URL/ODOO_DB/ODOO_USERNAME and a secret must all be set; an unset ODOO_URL
//     aborts rather than falling back to any host. It reads the same env vars server/index.js does, so
//     the secret is never typed into this file.
//   · The secret NEVER LEAVES raw(): axios attaches the serialized request body (which carries the
//     credential on authenticate) to every error it throws, so each throw is re-raised as a bare Error
//     with a message we constructed. Network-derived text is allowlisted to a printable subset
//     (safeExternalText) before printing, and a stdout/stderr write-hook aborts rather than emit any
//     representation of the secret. This mirrors tools/live/live-readcheck.mjs, where that lesson was learned.
//
// ── --selftest (makes NO network call at all) ───────────────────────────────────────────────────────
//     node tools/live/odoo-ilike-cert.mjs --selftest
//   Exercises the model predictor against a truth table, proves the read-only gate rejects writes, and
//   proves the generated (pattern, expected) pairs are self-consistent — all offline. It requires no
//   ODOO_URL and opens no socket. It exits non-zero if the model is wrong, which is what makes a passing
//   selftest evidence rather than decoration.
//
// ── the live run (an OPERATOR action — do NOT run it from this workstream) ───────────────────────────
//     node --env-file=.env tools/live/odoo-ilike-cert.mjs           # Node 20+, .env holding ODOO_* (see .env.example)
//   # or:  ODOO_URL=... ODOO_DB=... ODOO_USERNAME=... ODOO_PASSWORD=... node tools/live/odoo-ilike-cert.mjs
//   Point it ONLY at a host you are entitled to read. It issues read-only calls exclusively.
//   Exit 0  → real Odoo agrees with the model on every case: the normaliser proof's foundation holds.
//   Exit 1  → at least one case DISAGREED (the disagreements are printed). The normaliser proof rests on
//             an assumption real Odoo does not honour — every =ilike-based lookup in the codebase and
//             every mock that models it must be re-examined before the proof can be trusted. INVESTIGATE.
//   Exit 2  → could not certify (missing config, auth failure, transport error) — NOT a pass.

import axios from "axios";

const ARGV = process.argv.slice(2);
const SELFTEST = ARGV.includes("--selftest");

// ── THE MODEL: exactly the semantics every harness and every server-side =ilike lookup assumes ────────
const escapeRegexLiteral = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Odoo evaluates (i)like with SQL LIKE semantics under ESCAPE '\': `%` = any run, `_` = one char,
// `\x` = literal x, everything else literal. `=ilike`/`=like` are ANCHORED (whole-string); the plain
// `ilike`/`like` are substring. Case folding is on for the `i` variants.
function likeToRegex(pattern, { anchored, caseInsensitive }) {
  const p = String(pattern);
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "\\") {
      const nxt = p[i + 1];
      if (nxt === undefined) { re += escapeRegexLiteral("\\"); }   // trailing backslash → literal backslash
      else { re += escapeRegexLiteral(nxt); i++; }                 // \x → literal x (covers \%, \_, \\)
    } else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += escapeRegexLiteral(c);
  }
  return new RegExp((anchored ? "^" : "") + re + (anchored ? "$" : ""), caseInsensitive ? "i" : "");
}
function modelMatch(op, value, pattern) {
  const v = String(value ?? "");
  switch (op) {
    case "=":       return v === String(pattern);                                             // exact, case-sensitive
    case "=ilike":  return likeToRegex(pattern, { anchored: true,  caseInsensitive: true  }).test(v);
    case "=like":   return likeToRegex(pattern, { anchored: true,  caseInsensitive: false }).test(v);
    case "ilike":   return likeToRegex(pattern, { anchored: false, caseInsensitive: true  }).test(v);
    case "like":    return likeToRegex(pattern, { anchored: false, caseInsensitive: false }).test(v);
    default: throw new Error(`modelMatch: unmodelled operator ${op}`);
  }
}
// The server's escape() (server/index.js): neutralise `\`, `%`, `_` so a value is matched LITERALLY.
const escapeLike = (v) => String(v).replace(/([\\%_])/g, "\\$1");
const swapCase = (s) => String(s).replace(/[a-z]/g, (c) => c.toUpperCase()).replace(/[A-Z]/g, (c) => c.toLowerCase());
const hasLetter = (s) => /[A-Za-z]/.test(String(s));

// ── THE READ-ONLY GATE (pure, so --selftest can prove it rejects a write with no network) ─────────────
const READ_ONLY_METHODS = new Set(["search", "search_read", "read", "search_count", "fields_get", "check_object_reference"]);
function assertReadOnly(method) {
  if (!READ_ONLY_METHODS.has(method)) throw new Error(`BLOCKED non-read method: ${method}`);
}

// ── CASE GENERATOR ────────────────────────────────────────────────────────────────────────────────────
// Given a real field value, produce (op, pattern, expected, note) rows. `expected` is the MODEL'S verdict;
// the live run compares it to Odoo's. Cases are chosen so that a wildcard-vs-literal or case confusion in
// real Odoo would flip at least one of them.
function genCases(value) {
  const v = String(value);
  const L = v.length;
  const mid = Math.max(1, Math.floor(L / 2));
  const cases = [];
  const add = (op, pattern, note) => cases.push({ op, pattern, expected: modelMatch(op, value, pattern), note });

  // exact match, and its case-sensitivity
  add("=", v, "exact = matches");
  if (hasLetter(v)) add("=", swapCase(v), "= is case-SENSITIVE (swapped case must NOT match)");
  add("=ilike", v, "=ilike exact matches");
  if (swapCase(v) !== v) add("=ilike", swapCase(v), "=ilike is case-INSENSITIVE (swapped case matches)");
  if (v.toUpperCase() !== v) add("=ilike", v.toUpperCase(), "=ilike matches upper-cased pattern");
  if (hasLetter(v)) add("=like", swapCase(v), "=like is case-SENSITIVE (swapped case must NOT match)");

  // % wildcard
  add("=ilike", "%", "% matches any value");
  add("=ilike", v.slice(0, mid) + "%", "prefix% matches");
  add("=ilike", "%" + v.slice(mid), "%suffix matches");
  add("=ilike", v + "%", "value% matches (% can match empty)");

  // _ single-char wildcard
  if (L >= 2) add("=ilike", v.slice(0, -1) + "_", "trailing _ matches exactly one char");
  add("=ilike", v + "_", "value_ needs one MORE char → must NOT match");

  // literalness of ordinary characters
  add("=ilike", v + "Z", "extra literal char → must NOT match");
  if (L >= 1) {
    const k = Math.min(mid, L - 1);
    const other = v[k].toLowerCase() === "x" ? "y" : "x";
    add("=ilike", v.slice(0, k) + other + v.slice(k + 1), "a changed ordinary char → must NOT match (chars are literal)");
  }

  // ESCAPING — the property server-side escape() depends on. Inserting `\%` where the value has no literal
  // `%` must NOT match: if real Odoo treated `\%` as a wildcard it WOULD match, and this case flips.
  if (!v.includes("%")) add("=ilike", v.slice(0, mid) + "\\%" + v.slice(mid), "\\% is a LITERAL % (escaped), not a wildcard → must NOT match");
  // If the value itself carries a wildcard char, prove escape() makes the whole value match literally.
  if (v.includes("%") || v.includes("_")) add("=ilike", escapeLike(v), "escapeLike(value) matches the value literally (wildcards neutralised)");
  // And prove an UNescaped wildcard char in the value is treated as a wildcard by Odoo (the reason escape()
  // exists): replacing a literal `_` in the value with the pattern's own `_` still matches, trivially — so
  // instead assert the escaped form is required for a literal underscore, only when we actually have one.
  if (v.includes("_")) add("=ilike", v.replace(/_/g, "\\_"), "\\_ matches a literal underscore in the value");

  return cases;
}

// ── SELFTEST (no network) ─────────────────────────────────────────────────────────────────────────────
function selftest() {
  let pass = 0, fail = 0;
  const eq = (label, got, want) => {
    const ok = got === want;
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`);
    ok ? pass++ : fail++;
  };
  const throws = (label, fn) => {
    let threw = false; try { fn(); } catch { threw = true; }
    console.log(`  ${threw ? "PASS" : "FAIL"}  ${label}  (${threw ? "threw as required" : "DID NOT THROW"})`);
    threw ? pass++ : fail++;
  };

  console.log("model — the semantics the whole normaliser proof assumes:");
  eq('"abc" = "abc"',            modelMatch("=", "abc", "abc"), true);
  eq('"abc" = "ABC" (cs)',       modelMatch("=", "abc", "ABC"), false);
  eq('"abc" = "ab"',             modelMatch("=", "abc", "ab"), false);
  eq('"abc" =ilike "abc"',       modelMatch("=ilike", "abc", "abc"), true);
  eq('"abc" =ilike "ABC" (ci)',  modelMatch("=ilike", "abc", "ABC"), true);
  eq('"abc" =ilike "a%"',        modelMatch("=ilike", "abc", "a%"), true);
  eq('"abc" =ilike "%c"',        modelMatch("=ilike", "abc", "%c"), true);
  eq('"abc" =ilike "%"',         modelMatch("=ilike", "abc", "%"), true);
  eq('"abc" =ilike "a_c"',       modelMatch("=ilike", "abc", "a_c"), true);
  eq('"abc" =ilike "a_" (one)',  modelMatch("=ilike", "abc", "a_"), false);
  eq('"abc" =ilike "abc_"',      modelMatch("=ilike", "abc", "abc_"), false);
  eq('"abc" =ilike "abcd"',      modelMatch("=ilike", "abc", "abcd"), false);
  eq('"abc" =ilike "axc" (lit)', modelMatch("=ilike", "abc", "axc"), false);
  eq('"a%c" =ilike "a\\%c"',     modelMatch("=ilike", "a%c", "a\\%c"), true);
  eq('"abc" =ilike "a\\%c"',     modelMatch("=ilike", "abc", "a\\%c"), false);
  eq('"abc" =ilike "a\\%bc"',    modelMatch("=ilike", "abc", "a\\%bc"), false);  // wildcard-interp WOULD be true
  eq('"a_b" =ilike "a\\_b"',     modelMatch("=ilike", "a_b", "a\\_b"), true);
  eq('"axb" =ilike "a\\_b"',     modelMatch("=ilike", "axb", "a\\_b"), false);   // wildcard-interp WOULD be true
  eq('"abc" =like "ABC" (cs)',   modelMatch("=like", "abc", "ABC"), false);
  eq('"abc" =like "a%"',         modelMatch("=like", "abc", "a%"), true);

  console.log("read-only gate — a write must be refused before any HTTP call:");
  throws("assertReadOnly('create')", () => assertReadOnly("create"));
  throws("assertReadOnly('write')",  () => assertReadOnly("write"));
  throws("assertReadOnly('unlink')", () => assertReadOnly("unlink"));
  // ...and a read must NOT throw (a gate that rejects everything is as useless as one that rejects nothing).
  eq("assertReadOnly('search_read') allowed", (() => { try { assertReadOnly("search_read"); return "ok"; } catch { return "threw"; } })(), "ok");

  console.log("generator — every (pattern, expected) pair is self-consistent with the model:");
  let genFail = 0, genTotal = 0;
  for (const v of ["Kozman", "sample.person@example.test", "a_b", "PublicRoom%", "X"]) {
    for (const c of genCases(v)) {
      genTotal++;
      if (modelMatch(c.op, v, c.pattern) !== c.expected) { genFail++; console.log(`  FAIL  gen mismatch for ${JSON.stringify(v)} ${c.op} ${JSON.stringify(c.pattern)}`); }
    }
  }
  eq(`generator self-consistency (${genTotal} cases)`, genFail, 0);
  // The generator must also actually EXERCISE escaping — prove at least one \% case exists, so a passing
  // live run cannot be vacuous on the property escape() depends on.
  eq("generator emits at least one escaped-wildcard case", genCases("Kozman").some((c) => c.pattern.includes("\\%")), true);

  console.log(`\n${pass}/${pass + fail} selftest checks passed${fail ? " — SELFTEST FAILED" : ""}.`);
  console.log("No network call was made.");
  process.exit(fail ? 1 : 0);
}

if (SELFTEST) selftest();  // exits — nothing below runs, so no socket is ever opened in selftest mode

// ══ LIVE PATH BELOW THIS LINE — reached only WITHOUT --selftest, and only with a full ODOO_* config ══

// ── config (NO DEFAULT HOST) ──────────────────────────────────────────────────────────────────────────
const BASE = String(process.env.ODOO_URL || "").replace(/\/+$/, "");
const DB = process.env.ODOO_DB || "";
const USER = process.env.ODOO_USERNAME || "";
const SECRET = process.env.ODOO_PASSWORD || process.env.ODOO_API_KEY || "";
if (!BASE) {
  console.error("ABORT: ODOO_URL is not set. This probe has NO default host — it will not fall back to any");
  console.error("       server. Set ODOO_URL (and ODOO_DB, ODOO_USERNAME, ODOO_PASSWORD/ODOO_API_KEY), or");
  console.error("       run `node tools/live/odoo-ilike-cert.mjs --selftest` for the offline model check.");
  process.exit(2);
}
if (!DB || !USER || !SECRET) {
  console.error("ABORT: missing Odoo config. Need ODOO_URL, ODOO_DB, ODOO_USERNAME, and ODOO_PASSWORD or ODOO_API_KEY.");
  process.exit(2);
}

// ── secret redaction (mirrors tools/live/live-readcheck.mjs; see that file's header for why every layer here) ─
function secretForms() {
  const raw = String(SECRET);
  const forms = new Set([raw]);
  try { forms.add(JSON.stringify(raw).slice(1, -1)); } catch { /* not representable */ }
  try { forms.add(encodeURIComponent(raw)); } catch { /* not representable */ }
  try { forms.add(Buffer.from(raw, "utf8").toString("base64")); } catch { /* not representable */ }
  forms.add(raw.replace(/\\/g, "\\\\"));
  return [...forms].filter((f) => f && f.length >= 4);
}
const SECRET_FORMS = secretForms();
const scrub = (s) => { let out = String(s ?? ""); for (const f of SECRET_FORMS) out = out.split(f).join("[REDACTED]"); return out; };
const safeExternalText = (s, max = 200) => scrub(String(s ?? "")).replace(/[^\x20-\x7E]/g, ".").replace(/[^A-Za-z0-9 .,:;()\[\]/_@-]/g, ".").slice(0, max);
for (const stream of ["stdout", "stderr"]) {
  const w = process[stream].write.bind(process[stream]);
  process[stream].write = (chunk, ...rest) => {
    const text = typeof chunk === "string" ? chunk : String(chunk);
    if (SECRET_FORMS.some((f) => text.includes(f))) {
      w(`\n[FATAL] a credential was about to be written to ${stream}; aborting instead. Fix the leak path, not the guard.\n`);
      process.exit(3);
    }
    return w(chunk, ...rest);
  };
}
process.on("unhandledRejection", (e) => { console.error(scrub(`Unhandled: ${e?.message || e}`)); process.exit(2); });
process.on("uncaughtException", (e) => { console.error(scrub(`Uncaught: ${e?.message || e}`)); process.exit(2); });

try { console.log(`[target] ${new URL(BASE).host}  db=${DB}  user=${USER}  (read-only, =ilike certification)`); }
catch { console.error("ABORT: ODOO_URL is not a valid URL."); process.exit(2); }

// ── transport — the secret never leaves this function (see live-readcheck.mjs) ────────────────────────
async function raw(service, method, args) {
  let res;
  try {
    res = await axios.post(`${BASE}/jsonrpc`, { jsonrpc: "2.0", method: "call", params: { service, method, args }, id: 1 }, { timeout: 45000 });
  } catch (err) {
    const status = err?.response?.status;
    throw new Error(`${service}.${method} transport failure: ${err?.code || "error"}${status ? ` (HTTP ${status})` : ""}`);
  }
  if (res.data?.error) throw new Error(safeExternalText(res.data.error.data?.message || res.data.error.message || "Odoo error"));
  return res.data?.result;
}
const uid = await raw("common", "authenticate", [DB, USER, SECRET, {}]);
if (!uid) { console.error("ABORT: authentication failed — check ODOO_USERNAME and the password/API key."); process.exit(2); }
async function rpc(model, method, args = [], kwargs = {}) {
  assertReadOnly(method);                       // THE GATE — a non-read method never reaches the wire
  return raw("object", "execute_kw", [DB, uid, SECRET, model, method, args, kwargs]);
}

// ── pick real anchor records to derive patterns from ──────────────────────────────────────────────────
// res.users.login and res.partner.name are the exact fields the codebase runs =ilike against.
async function anchors() {
  const out = [];
  const users = await rpc("res.users", "search_read", [[["login", "!=", false]]], { fields: ["id", "login"], limit: 12 });
  for (const u of users) if (typeof u.login === "string" && u.login.length >= 3) out.push({ model: "res.users", field: "login", id: u.id, value: u.login });
  const partners = await rpc("res.partner", "search_read", [[["name", "!=", false]]], { fields: ["id", "name"], limit: 12 });
  for (const p of partners) if (typeof p.name === "string" && p.name.length >= 3) out.push({ model: "res.partner", field: "name", id: p.id, value: p.name });
  // Prefer variety: at least one anchor with a letter (case tests) and, if any exists, one containing a
  // wildcard char (escape tests). Keep it small — one driver run, minimal reads.
  const withLetter = out.filter((a) => hasLetter(a.value));
  const withWild = out.filter((a) => /[%_]/.test(a.value));
  const chosen = [];
  if (withLetter[0]) chosen.push(withLetter[0]);
  if (withWild[0] && !chosen.includes(withWild[0])) chosen.push(withWild[0]);
  for (const a of out) { if (chosen.length >= 4) break; if (!chosen.includes(a)) chosen.push(a); }
  return chosen;
}

// ── the certification ─────────────────────────────────────────────────────────────────────────────────
console.log("");
const picked = await anchors();
if (!picked.length) { console.error("ABORT: no anchor record with a usable login/name was found — cannot certify."); process.exit(2); }

let agree = 0, disagree = 0;
const failures = [];
for (const a of picked) {
  console.log(`anchor  ${a.model}.${a.field} #${a.id} = "${safeExternalText(a.value, 60)}"`);
  for (const c of genCases(a.value)) {
    // Isolate to THIS record: search returns [id] iff the record matches the operator, [] otherwise.
    const ids = await rpc(a.model, "search", [[["id", "=", a.id], [a.field, c.op, c.pattern]]], { limit: 1 });
    const matched = Array.isArray(ids) && ids.map(Number).includes(Number(a.id));
    const ok = matched === c.expected;
    ok ? agree++ : disagree++;
    if (!ok) failures.push({ anchor: `${a.model}.${a.field}#${a.id}`, op: c.op, pattern: c.pattern, expected: c.expected, gotOdoo: matched, note: c.note });
    console.log(`  ${ok ? "OK  " : "DIFF"}  ${a.field} ${c.op} ${JSON.stringify(safeExternalText(c.pattern, 40)).padEnd(30)} model=${String(c.expected).padEnd(5)} odoo=${String(matched).padEnd(5)} ${c.note}`);
  }
  console.log("");
}

console.log(`${agree}/${agree + disagree} cases agree between real Odoo and the model.`);
if (disagree) {
  console.log("\nDISAGREEMENTS — real Odoo does NOT match the assumption the normaliser proof rests on:");
  for (const f of failures) console.log(`  - ${f.anchor}: ${f.field} ${f.op} ${JSON.stringify(safeExternalText(f.pattern, 40))} → model ${f.expected}, Odoo ${f.gotOdoo}  [${f.note}]`);
  console.log("\nEvery =ilike-based lookup in the codebase and every mock that models it must be re-examined.");
  process.exit(1);
}
console.log("Real Odoo's =ilike / = semantics match the model. The normaliser proof's foundation holds.");
console.log("Done — read-only, no writes issued.");
process.exit(0);
