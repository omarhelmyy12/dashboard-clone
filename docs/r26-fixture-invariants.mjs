// R-26 / UID 1381 — the fixture invariants, asserted DIRECTLY rather than inferred from a green suite.
//
// WHY THIS EXISTS AND WHY IT IS NOT THE FOUR CONSUMER SUITES.
// docs/fixtures/ is read by rbac-stage1, rbac-stage2, crm-hotfix and project-managerid. Those suites
// join on IDs and count rows. A rewrite that broke the login<->email pairing, or left a project
// pointing at a display name that no longer matches its user, can leave every one of those tallies
// unchanged. A suite can pass over a fixture that has quietly lost a relationship, so the relationships
// are asserted here as themselves.
//
// AND IT ASSERTS THE REWRITE ACTUALLY HAPPENED. In `assert` mode every address must differ from the
// snapshot. A no-op rewrite passes all four consumer suites trivially — that is precisely how this
// round could have gone green having changed nothing.
//
// IT PRINTS NO IDENTITY VALUES, which is why it can live in-tree. Every fact is a count, a boolean, or
// a SALTED HASH; the salt is random per snapshot and stored beside the hashes, so values are comparable
// within a snapshot/assert pair and meaningless outside it. It carries no identity of its own, so it is
// not itself a subject for docs/identity-leak-check.mjs.
//
// Modes:
//   node docs/r26-fixture-invariants.mjs                  verify  — the invariants hold NOW, and no
//                                                          real-domain address remains (the regression
//                                                          row; this is the default)
//   node docs/r26-fixture-invariants.mjs snapshot <file>  capture the pre-rewrite structure
//   node docs/r26-fixture-invariants.mjs assert   <file>  re-derive and compare against that snapshot
//   node docs/r26-fixture-invariants.mjs list <path>      validate an identity list against the
//                                                          fixtures — see validateList below
//
// Exit 0 = all assertions passed.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const FX = path.join(APP, "docs", "fixtures");

// R-29 — RUN THE CLI ONLY WHEN INVOKED DIRECTLY. This file exports the functions its own regression
// imports (`coverageResidue`, `scopeOutside`, `applyOne`, …). Without this guard, importing it ran
// `verify` mode and called process.exit — so the importing test terminated, printing this file's
// results and exit 0, and reading exactly like a pass. A module that exits on import cannot be tested
// by anything, and the failure presents as the test "passing".
const isMain = (() => {
  try { return fs.realpathSync(process.argv[1] || "") === fs.realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
})();

const mode = process.argv[2] || "verify";
const snapPath = process.argv[3];
if (isMain && !["verify", "snapshot", "assert", "list"].includes(mode)) {
  console.error("usage: node docs/r26-fixture-invariants.mjs [verify | snapshot <f> | assert <f> | list <f> [--against <ref>]]");
  process.exit(2);
}
if (isMain && mode !== "verify" && !snapPath) { console.error(`${mode} needs a file path`); process.exit(2); }

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// A NON-global twin, deliberately. `EMAIL` carries /g, and .test() on a /g regex advances lastIndex
// between calls — so the same string tests true, then false, then true. Every single-value test below
// uses this one; the /g form is only ever used with .match().
const EMAIL1 = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
// Reserved domains, matching the allowlist docs/identity-leak-check.mjs uses. An unknown domain is
// treated as REAL until proven reserved — the same fail-closed direction, for the same reason.
const RESERVED = /(^|\.)(test|example|invalid|localhost)$|(^|\.)example\.(com|org|net)$/i;

const read = (f) => JSON.parse(fs.readFileSync(path.join(FX, f), "utf8"));
const realAddressesIn = (body) => (body.match(EMAIL) || [])
  .filter((m) => !RESERVED.test(m.split("@")[1])).map((m) => m.toLowerCase());

const salt = mode === "assert"
  ? JSON.parse(fs.readFileSync(snapPath, "utf8")).salt
  : crypto.randomBytes(16).toString("hex");
const H = (v) => crypto.createHash("sha256").update(salt + String(v).trim().toLowerCase()).digest("hex").slice(0, 12);

function derive() {
  const odoo = read("odoo-fixture.json");
  const accts = read("prod-accounts.json");
  const readme = fs.readFileSync(path.join(FX, "README.md"), "utf8");

  const loginSet = [...new Set(odoo.users.map((u) => String(u.login).toLowerCase()))].map(H).sort();
  const emailSet = [...new Set(accts.map((a) => String(a.email).toLowerCase()))].map(H).sort();

  const namePairs = accts.map((a) => {
    const u = odoo.users.find((x) => String(x.login).toLowerCase() === String(a.email).toLowerCase());
    return { paired: !!u, agree: !!u && String(u.name).trim() === String(a.name).trim() };
  });

  const userById = new Map(odoo.users.map((u) => [u.id, u]));
  const userRefs = (odoo.projects || []).filter((p) => Array.isArray(p.user_id)).map((p) => ({
    project: p.id,
    id: p.user_id[0],
    resolves: userById.has(p.user_id[0]),
    labelMatches: userById.has(p.user_id[0]) && String(userById.get(p.user_id[0]).name).trim() === String(p.user_id[1]).trim(),
  }));

  const m2o = [];
  for (const p of odoo.projects || []) for (const k of ["partner_id", "user_id"]) {
    if (Array.isArray(p[k])) m2o.push({ field: k, id: p[k][0], person: /^[A-Z][a-z]+\s+[A-Z]/.test(String(p[k][1])) });
  }

  const residual = [...new Set([
    ...realAddressesIn(JSON.stringify(odoo)),
    ...realAddressesIn(JSON.stringify(accts)),
    ...realAddressesIn(readme),
  ])];
  const domains = [...new Set(residual.map((a) => a.split("@")[1]))];

  return {
    salt,
    counts: { users: odoo.users.length, accounts: accts.length, projects: (odoo.projects || []).length, tasks: (odoo.tasks || []).length },
    inv1: { loginSet, emailSet, equal: JSON.stringify(loginSet) === JSON.stringify(emailSet) },
    inv2: { total: namePairs.length, paired: namePairs.filter((p) => p.paired).length, agreeing: namePairs.filter((p) => p.agree).length },
    inv3: {
      refs: userRefs.length,
      resolving: userRefs.filter((r) => r.resolves).length,
      labelMatching: userRefs.filter((r) => r.labelMatches).length,
      wiring: userRefs.map((r) => `${r.project}:${r.id}`).sort(),
    },
    inv4: {
      total: m2o.length,
      personShaped: m2o.filter((x) => x.person).length,
      byField: Object.fromEntries(["partner_id", "user_id"].map((f) => [f, m2o.filter((x) => x.field === f).length])),
      ids: m2o.map((x) => `${x.field}:${x.id}`).sort(),
      distinctPartnerIds: [...new Set(m2o.filter((x) => x.field === "partner_id").map((x) => x.id))].length,
    },
    residualRealAddresses: residual.length,
    residualRealDomains: domains.length,
  };
}

// ── LIST VALIDATION — a replacement must actually REPLACE something ──────────────────────────────
//
// The population cross-check (list vs fixtures) is necessary and not sufficient. A row can be present,
// correctly paired, and still change nothing:
//
//   · synthetic IDENTICAL to the real value — substitution runs, reports success, changes nothing;
//   · synthetic differing only by CASE — the same, for a case-insensitive replace;
//   · synthetic CONTAINING its own real value — the replacement RE-INTRODUCES what it just removed;
//   · synthetic containing ANOTHER real value — same, one step removed.
//
// Every one of these leaves a real identity in the tree while the tooling reports work done, and all
// four survive a naive "did the file change?" check, because the file does change. This is why the
// checks are here rather than in the throwaway script that consumed them once: the method is the part
// worth reviewing, and the next round to touch an identity list should not have to rediscover it.
//
// It parses "REAL  ->  SYNTHETIC" rows, ignores #-comments and section headers, and PRINTS NO VALUES.
export function parseList(text) {
  const map = new Map(); const meta = new Map();
  let section = 0, line = 0, malformed = 0;
  for (const raw of text.split(/\r?\n/)) {
    line++;
    const l = raw.replace(/﻿/g, "").trim();
    if (/SECTION\s*1/i.test(l)) section = 1;
    if (/SECTION\s*2/i.test(l)) section = 2;
    if (!l || l.startsWith("#")) continue;
    const parts = l.split(/\s*->\s*/).map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2) { malformed++; continue; }
    map.set(parts[0], parts[1]);
    meta.set(parts[0], { line, section, isAddress: EMAIL1.test(parts[0]) });
  }
  return { map, meta, malformed };
}

// ── R-29 / UID 1592 — scope declaration, expansion, and application ──────────────────────────────
//
// A list can declare the paths it claims to cover with a `# scope: <spec>,<spec>` header. Absent one,
// the default is the fixtures directory — which is what the validator's file reads were silently
// confined to before, and stating it is the point: an assumed scope is the one nobody re-checks.
// A trailing "/" is a directory prefix; "*" globs a basename; anything else is an exact path.
export const APP_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
export const DEFAULT_SCOPE = ["docs/fixtures/"];

export function parseScope(text) {
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/﻿/g, "").trim().match(/^#\s*scope\s*:\s*(.+)$/i);
    if (m) {
      const spec = m[1].split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
      if (spec.length) return spec;
    }
  }
  return DEFAULT_SCOPE;
}

export function trackedTextFiles() {
  return execSync("git ls-files", { cwd: APP_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n").filter(Boolean).filter((f) => /\.(mjs|js|jsx|ts|tsx|md|json|sh|yml|yaml|txt)$/i.test(f));
}

export function expandScope(spec, tracked) {
  const out = new Set();
  for (const s of spec) {
    if (s.endsWith("/")) { for (const f of tracked) if (f.startsWith(s)) out.add(f); continue; }
    if (s.includes("*")) {
      const re = new RegExp(`^${s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`);
      for (const f of tracked) if (re.test(f)) out.add(f);
      continue;
    }
    if (tracked.includes(s)) out.add(s);
  }
  return [...out].sort();
}

// Whole-token counting and replacement use the DETECTOR's boundary — (?<![A-Za-z0-9])…(?![A-Za-z0-9]) —
// not a stricter one. R-26: a rewriter whose boundary also excluded . _ % + - never matched a constant
// of the form `P_<NAME>=77` while identity-leak-check's segment channel did, so the token was flagged
// and never replaced. A validator that models a narrower boundary than the detector it is validating
// against reports coverage the rewrite will not deliver.
const tokenRe = (v, flags) => new RegExp(`(?<![A-Za-z0-9])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, flags);
export const countWholeToken = (body, v) => (body.match(tokenRe(v, "gi")) || []).length;
// Case-insensitive, case-preserving — the same name appears capitalised in prose, lowercase in a
// local-part and upper-case in a constant, and a case-sensitive replace cleans two of the three.
export const applyOne = (body, from, to) => body.replace(tokenRe(from, "gi"), (m) => {
  if (m === m.toUpperCase() && m !== m.toLowerCase()) return to.toUpperCase();
  if (m === m.toLowerCase()) return to.toLowerCase();
  // Capitalised, or mixed. The earlier version returned the replacement verbatim here, which is right
  // only when the map's value already carries the intended casing. A LOWERCASE key ("marchbank")
  // matching CAPITALISED prose ("Marchbank") then produced a lowercase replacement mid-sentence —
  // found by docs/r29-list-validator-selftest.mjs, not by any run over the real fixtures, because
  // longest-first happened to replace the full capitalised name before the bare token was reached.
  if (m[0] === m[0].toUpperCase()) return to.charAt(0).toUpperCase() + to.slice(1);
  return to;
});

// The two R-29 rows as pure functions over an injected {rel -> body} map, so they can be exercised
// against controlled inputs without a repository. `sweep` is passed in rather than imported here to
// keep this file usable when identity-leak-check is unavailable — its absence is reported as a failure
// at the call site, never as a pass.
export function coverageResidue(map, files, sweep, ids) {
  const ordered = [...map].sort((a, b) => b[0].length - a[0].length);
  let residue = 0, matched = 0, scanned = 0;
  const dirty = [];
  for (const [rel, original] of files) {
    scanned++;
    let body = original;
    for (const [from] of ordered) matched += countWholeToken(body, from);
    for (const [from, to] of ordered) body = applyOne(body, from, to);
    const h = sweep(body, ids);
    const t = h.address + h.local + h.segment;
    if (t) { residue += t; dirty.push(`${rel} (${t})`); }
  }
  return { residue, matched, scanned, dirty };
}

export function scopeOutside(map, files, inScopeSet) {
  const outside = new Map();
  let total = 0;
  for (const [rel, body] of files) {
    for (const from of map.keys()) {
      const n = countWholeToken(body, from);
      if (!n) continue;
      total += n;
      if (!inScopeSet.has(rel)) outside.set(rel, (outside.get(rel) || 0) + n);
    }
  }
  return { outside, outsideTotal: [...outside.values()].reduce((a, b) => a + b, 0), total };
}

export function validateList(map, realValuesInFixtures) {
  const real = new Set(realValuesInFixtures);
  return {
    identical: [...map].filter(([f, t]) => f === t).map(([f]) => f),
    caseOnly: [...map].filter(([f, t]) => f !== t && f.toLowerCase() === t.toLowerCase()).map(([f]) => f),
    selfContaining: [...map].filter(([f, t]) => f !== t && t.includes(f)).map(([f]) => f),
    crossContaining: [...map].filter(([f, t]) => [...map.keys()].some((k) => k !== f && real.has(k) && t.includes(k))).map(([f]) => f),
  };
}

// Everything below is the CLI. Guarded, so an importer gets the exports and nothing else.
if (!isMain) { /* imported as a module — no side effects, no output, no exit */ }
else await runCli();

async function runCli() {
const now = derive();
let pass = 0, fail = 0;
const check = (n, c, d = "") => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };

if (mode === "list") {
  const odoo = read("odoo-fixture.json"), accts = read("prod-accounts.json");
  const readme = fs.readFileSync(path.join(FX, "README.md"), "utf8");
  const realValues = [
    ...new Set([...realAddressesIn(JSON.stringify(odoo)), ...realAddressesIn(JSON.stringify(accts)), ...realAddressesIn(readme)]),
    ...new Set([...odoo.users.map((u) => String(u.name).trim()), ...accts.map((a) => String(a.name).trim())]),
    ...new Set((odoo.projects || []).filter((p) => Array.isArray(p.partner_id)).map((p) => String(p.partner_id[1]).trim())),
  ];
  const { map, malformed } = parseList(fs.readFileSync(snapPath, "utf8"));
  const v = validateList(map, realValues);
  const shape = (s) => EMAIL1.test(s) ? "<address>" : `<${s.split(/\s+/).length}w/${s.length}ch>`;
  console.log("=== identity list validation (no values printed) ===");
  console.log(`  rows: ${map.size}   malformed: ${malformed}`);
  check("no row maps a real value to ITSELF (pure no-op)", v.identical.length === 0, v.identical.map(shape).join(" "));
  check("no row differs only by CASE", v.caseOnly.length === 0, v.caseOnly.map(shape).join(" "));
  check("no synthetic CONTAINS its own real value (would re-introduce it)",
    v.selfContaining.length === 0, v.selfContaining.map(shape).join(" "));
  check("no synthetic contains ANOTHER real value from the fixtures",
    v.crossContaining.length === 0, v.crossContaining.map(shape).join(" "));
  const syntheticAddrsReal = [...map.values()].filter((t) => EMAIL1.test(t) && !RESERVED.test(String(t).match(EMAIL1)[0].split("@")[1]));
  check("every synthetic address is on a RESERVED domain", syntheticAddrsReal.length === 0, `${syntheticAddrsReal.length} on a real domain`);
  const dupes = Object.entries([...map.values()].reduce((m, t) => ((m[t] = (m[t] || 0) + 1), m), {})).filter(([, c]) => c > 1);
  check("no synthetic value is reused (two identities must not collapse into one)", dupes.length === 0, `${dupes.length} reused`);

  // THE BROADER SET, and the reason this row exists. The four checks above compare a synthetic against
  // the real values PRESENT IN THE FIXTURES. docs/identity-leak-check.mjs derives a wider vocabulary
  // from history — bare local-parts and >3-char dot-segments, covering people beyond the seven here.
  // A synthetic that happens to contain one of those tokens as a standalone word re-introduces an
  // identity the checker will flag, from a value that looked clean against the narrower comparison.
  // Measured, not hypothetical: one synthetic in this round's list does exactly that.
  try {
    const leak = await import(new URL("./identity-leak-check.mjs", import.meta.url).href);
    const ids = leak.applyGeneric(leak.deriveIdentities());
    const tokenHit = (v) => [...ids.segments, ...ids.locals]
      .filter((t) => new RegExp(`(?<![A-Za-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, "i").test(v));
    const offenders = [...map.values()].filter((t) => tokenHit(t).length > 0);
    check("no synthetic contains a token DERIVED FROM HISTORY (the checker's wider vocabulary)",
      offenders.length === 0, `${offenders.length} synthetic value(s) would re-introduce a derived token`);
  } catch (e) {
    console.log(`  SKIP  derived-token cross-check — could not load identity-leak-check.mjs (${e.code || "error"})`);
    console.log("        NOT counted as a pass: an unrunnable check is unknown, not clean.");
    fail++;
  }

  // ── R-29 / UID 1592 — THE TWO ROWS THAT ACTUALLY APPLY THE MAP ─────────────────────────────────
  //
  // Everything above is a PROPERTY OF THE MAPPING: no-op, case, containment, reserved domain, reuse,
  // derived tokens. Not one of them applies the map to a file and looks at what is left. Measured with
  // the retired R-26 list: repair only what the rows above report, and the validator returns 7/7 exit 0
  // — and applying that certified list leaves SIXTEEN residual hits. A validator that certifies a list
  // that does not work is worse than no validator, because the green is what stops anyone re-checking.
  //
  // Two rows close it, and each catches a defect class the property checks structurally cannot see.
  const scopeSpec = parseScope(fs.readFileSync(snapPath, "utf8"));
  const tracked = trackedTextFiles();
  const inScope = expandScope(scopeSpec, tracked);
  console.log(`  declared scope: ${scopeSpec.join(", ")}${scopeSpec === DEFAULT_SCOPE ? "  (default — the list declared none)" : ""}`);
  console.log(`  in-scope files: ${inScope.length} of ${tracked.length} tracked text file(s)`);
  check("the declared scope resolves to at least one tracked file (an empty scope certifies nothing)",
    inScope.length > 0, `${inScope.length} file(s)`);

  // COVERAGE — apply the map to an in-memory copy and RE-DERIVE. This is the only row that catches a
  // FORM MISMATCH: a key holding a full address, applied to a file that carries the bare local-part.
  // Every property check passes on such a list — the mapping is well-formed; it simply does not match
  // the text. It subsumes the containment rows, which are the same defect caught one step earlier.
  // AGAINST WHICH STATE. A list is written for the tree that still CARRIES the identities. Run against
  // an already-cleaned tree the row is vacuously green — there is nothing left to mismatch — which is
  // exactly what happened the first time this row was written: the retired list scored 0 residue over
  // the post-cleanup fixtures and the form mismatch stayed invisible. `--against <ref>` reads the
  // in-scope files from a git ref instead of the working tree, so a retired list can be re-measured
  // against the state it was actually written for. Default is the working tree, the normal case.
  const againstIdx = process.argv.indexOf("--against");
  const against = againstIdx === -1 ? null : process.argv[againstIdx + 1];
  const readTarget = (rel) => against
    ? execSync(`git show ${against}:${rel}`, { cwd: APP_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] })
    : fs.readFileSync(path.join(APP_ROOT, rel), "utf8");
  if (against) console.log(`  coverage measured against: ${against} (not the working tree)`);

  try {
    const leak = await import(new URL("./identity-leak-check.mjs", import.meta.url).href);
    const ids = leak.applyGeneric(leak.deriveIdentities());
    const targetFiles = new Map();
    for (const rel of inScope) { try { targetFiles.set(rel, readTarget(rel)); } catch { /* absent at ref */ } }
    const { residue, matched, scanned, dirty } = coverageResidue(map, targetFiles, leak.sweep, ids);
    // THE COUNTS ARE IN THE PREDICATE, both of them. `residue === 0` is vacuously true over zero files,
    // and equally vacuous when the map matches nothing in them — a list of well-formed keys that the
    // text never contains removes nothing and leaves no residue it was responsible for. A map that
    // matches NOTHING is the form-mismatch defect in its purest form, so it fails here rather than
    // reading as complete coverage.
    check("COVERAGE: applying the map leaves ZERO residue, over a non-empty file set it actually matches",
      scanned > 0 && matched > 0 && residue === 0,
      `${residue} residual hit(s) across ${scanned} file(s); map matched ${matched} occurrence(s)` +
      (dirty.length ? " — " + dirty.slice(0, 4).join(", ") : ""));
  } catch (e) {
    console.log(`  SKIP  coverage row — could not load identity-leak-check.mjs (${e.code || "error"})`);
    console.log("        NOT counted as a pass: an unrunnable check is unknown, not clean.");
    fail++;
  }

  // SCOPE — every real value, counted across ALL tracked files. A value living outside the declared
  // scope is invisible to a validator whose file reads are confined to it, and stays behind after a
  // rewrite that reports success. R-26's section 2 is the worked example: seven partner labels, 18 of
  // their occurrences in docs/rbac-stage2-matrix.mjs, none of them in docs/fixtures/.
  {
    const allFiles = new Map();
    for (const rel of tracked) {
      try { allFiles.set(rel, against ? readTarget(rel) : fs.readFileSync(path.join(APP_ROOT, rel), "utf8")); } catch { /* absent */ }
    }
    const { outside, outsideTotal, total } = scopeOutside(map, allFiles, new Set(inScope));
    check("SCOPE: no real value occurs OUTSIDE the declared scope, and the values do occur at all",
      total > 0 && outsideTotal === 0,
      `${outsideTotal} occurrence(s) outside, ${total} total` +
      (outside.size ? ` — ${[...outside].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([f, n]) => `${f} (${n})`).join(", ")}` : ""));
  }

  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail === 0 ? 0 : 1);
}

if (mode === "snapshot") {
  fs.writeFileSync(snapPath, JSON.stringify(now, null, 2));
  console.log("snapshot written (salted hashes; no identity values)");
  console.log(`  counts : ${JSON.stringify(now.counts)}`);
  console.log(`  INV-1  : set equality ${now.inv1.equal}`);
  console.log(`  INV-2  : ${now.inv2.agreeing}/${now.inv2.total} display names agree`);
  console.log(`  INV-3  : ${now.inv3.resolving}/${now.inv3.refs} user_id refs resolve, ${now.inv3.labelMatching} label-match`);
  console.log(`  INV-4  : ${now.inv4.total} many2one labels, ${now.inv4.personShaped} person-shaped`);
  console.log(`  residual real-domain addresses: ${now.residualRealAddresses} across ${now.residualRealDomains} domain(s)`);
  process.exit(0);
}

console.log(`=== R-26 fixture invariants (${mode}) ===`);

// ── the four invariants, stated as themselves ────────────────────────────────────────────────────
check("INV-1  odoo users[].login set == prod-accounts[].email set",
  now.inv1.equal, `${now.inv1.loginSet.length} address(es) each side`);
check("INV-2  same address carries an identical display name in BOTH files",
  now.inv2.total > 0 && now.inv2.agreeing === now.inv2.total && now.inv2.paired === now.inv2.total,
  `${now.inv2.agreeing}/${now.inv2.total}`);
check("INV-3  every projects[].user_id resolves into users[]",
  now.inv3.refs > 0 && now.inv3.resolving === now.inv3.refs, `${now.inv3.resolving}/${now.inv3.refs}`);
check("INV-3  …and each label still matches that user's display name",
  now.inv3.labelMatching === now.inv3.refs, `${now.inv3.labelMatching}/${now.inv3.refs}`);
check("INV-4  many2one labels intact (count + person-shape + per-field split)",
  now.inv4.total > 0 && now.inv4.byField.partner_id > 0 && now.inv4.byField.user_id > 0,
  `${now.inv4.total} total, ${now.inv4.personShaped} person-shaped, ${JSON.stringify(now.inv4.byField)}`);

// ── the point of the round ───────────────────────────────────────────────────────────────────────
check("ZERO real-domain addresses remain in docs/fixtures/",
  now.residualRealAddresses === 0, `${now.residualRealAddresses} remaining across ${now.residualRealDomains} domain(s)`);

if (mode === "assert") {
  const before = JSON.parse(fs.readFileSync(snapPath, "utf8"));
  console.log("\n--- compared against the pre-rewrite snapshot ---");
  check("counts unchanged (users/accounts/projects/tasks)",
    JSON.stringify(before.counts) === JSON.stringify(now.counts), JSON.stringify(now.counts));
  check("the SAME number of addresses, not fewer (nothing was dropped)",
    before.inv1.loginSet.length === now.inv1.loginSet.length,
    `${before.inv1.loginSet.length} -> ${now.inv1.loginSet.length}`);
  // the row that catches a rewrite which did nothing
  check("EVERY address actually CHANGED (a no-op rewrite is not a pass)",
    now.inv1.loginSet.every((h) => !before.inv1.loginSet.includes(h)),
    `${now.inv1.loginSet.filter((h) => before.inv1.loginSet.includes(h)).length} unchanged`);
  check("INV-2 ratio preserved", before.inv2.total === now.inv2.total && before.inv2.agreeing === now.inv2.agreeing);
  check("INV-3 project->user id wiring is byte-identical",
    JSON.stringify(before.inv3.wiring) === JSON.stringify(now.inv3.wiring));
  check("INV-3 label-match count preserved", before.inv3.labelMatching === now.inv3.labelMatching);
  check("INV-4 many2one id wiring is byte-identical",
    JSON.stringify(before.inv4.ids) === JSON.stringify(now.inv4.ids));
  check("INV-4 person-shape count preserved (a label did not become non-person-shaped)",
    before.inv4.personShaped === now.inv4.personShaped,
    `${before.inv4.personShaped} -> ${now.inv4.personShaped}`);
  check("CONTROL: there WERE real addresses before (so the zero above is not vacuous)",
    before.residualRealAddresses > 0, `${before.residualRealAddresses} before`);
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail === 0 ? 0 : 1);
}
