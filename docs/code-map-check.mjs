// Ticket 1892 - the code map's check. Grades tools/code-map.mjs by the FILE IT WRITES (the markdown a session
// reads), never by its internals.
//
//   node docs/code-map-check.mjs          exit 0 = the baseline passes AND every mutant is killed
//
// Runs the generator into temp files only (never docs/code-map.md), starts no server and binds no port.
//
// WHAT IT ASSERTS, on the map of the current tree:
//   determinism  two runs on the unchanged tree are byte-identical (sha256 printed);
//   functions    the Functions section has at least MIN_FUNCTIONS rows, the same number the Summary states,
//                and a heading for every file the globs name (enumerated here, independently of the tool);
//   routes       every key of the route registry appears in the Routes table EXACTLY once. The keys are read
//                here with a plain regex over server/index.js's define([...]) block, not with the tool's
//                parser, and the table's row count must equal the number of app.<verb>( registrations the
//                same kind of regex counts. Each permission cell must agree with the independent test-only
//                oracle docs/uid1620-expected-route-policy.mjs (class and capability set), for every key
//                the oracle and the registry share; the Summary's unknown count must equal the cells that
//                say "unknown";
//   stores       accounts.json, roles.json, engagements.json, notifications.json, audit-log.json and
//                monthly-closing-signoffs.json each have a section with at least one writer function and at
//                least one writing route; and every route a store section lists is a route row whose
//                "Stores written" cell names that store (the two views of the same derivation agree).
//
// NON-VACUITY. The same grade() then runs on mutants and must FAIL on each: four edits of the output text
// (a route dropped, a route duplicated, a known store's writers blanked, a permission changed) and three
// edits of the generator's own source, applied to a temp copy by applyEdit() below (the edit must match
// exactly once, and the mutated source must differ): route order made unstable (must break determinism),
// shared/ dropped from the file list, and parametric writers disabled.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { UID1620_EXPECTED_ROUTE_POLICY } from "./uid1620-expected-route-policy.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const GENERATOR = path.join(ROOT, "tools", "code-map.mjs");
// First run on 5cff74e (2026-09-25): 1483 functions. The floor sits below it so an ordinary refactor does not
// trip it, and far above what a lost file set or a broken walker would leave.
const MIN_FUNCTIONS = 1400;
const KNOWN_STORES = ["accounts.json", "roles.json", "engagements.json", "notifications.json", "audit-log.json", "monthly-closing-signoffs.json"];

const sha = (text) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
const normalizeEol = (text) => text.replace(/\r\n/g, "\n");

function runGenerator(script, out) {
  const run = spawnSync(process.execPath, [script, "--root", ROOT, "--out", out], { encoding: "utf8", timeout: 180000 });
  return { ok: run.status === 0 && fs.existsSync(out), status: run.status, stderr: (run.stderr || "").trim(), stdout: (run.stdout || "").trim() };
}

// ── independent oracles (read here, not by the tool) ────────────────────────────────────────────────
function registryKeysFromSource() {
  const src = fs.readFileSync(path.join(ROOT, "server", "index.js"), "utf8");
  const start = src.indexOf("routeAuthorityRegistry.define([");
  if (start < 0) throw new Error("routeAuthorityRegistry.define([ not found in server/index.js");
  const end = src.indexOf("\n]);", start);
  if (end < 0) throw new Error("end of the define([...]) block not found");
  return [...src.slice(start, end).matchAll(/^\s*\["((?:POST|PUT|PATCH|DELETE) \/[^"]*)"/gm)].map((m) => m[1]);
}
function registrationCountFromSource() {
  const src = fs.readFileSync(path.join(ROOT, "server", "index.js"), "utf8");
  return [...src.matchAll(/^\s*app\.(get|post|put|patch|delete|all|head|options)\(/gm)].length;
}
function expectedFiles() {
  const out = [];
  const filesIn = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name);
  for (const n of filesIn("server")) if (n.endsWith(".mjs") || n === "index.js") out.push(`server/${n}`);
  for (const n of filesIn("shared")) if (n.endsWith(".mjs")) out.push(`shared/${n}`);
  const walk = (dir) => {
    for (const d of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (d.isDirectory()) walk(`${dir}/${d.name}`);
      else if (/\.(js|jsx)$/.test(d.name)) out.push(`${dir}/${d.name}`);
    }
  };
  walk("src");
  return out;
}

// ── reading the map ─────────────────────────────────────────────────────────────────────────────────
function section(text, heading) {
  const lines = normalizeEol(text).split("\n");
  const start = lines.findIndex((l) => l === heading || l.startsWith(`${heading} `));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end);
}
const cells = (row) => row.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
const bodyRows = (lines) => lines.filter((l) => l.startsWith("| ") && !/^\| (Method|Where|Store|Registered) \|/.test(l));
const unquote = (c) => c.replace(/^`|`$/g, "");

function grade(text, second = null) {
  const failures = [];
  const fail = (area, message) => failures.push(`${area}: ${message}`);
  if (second !== null && text !== second) {
    const a = text.split("\n"); const b = second.split("\n");
    const at = a.findIndex((line, i) => line !== b[i]);
    fail("determinism", `run 1 and run 2 differ (sha ${sha(text)} vs ${sha(second)}; first difference at line ${at + 1})`);
  }

  // functions
  const summary = section(text, "## Summary") || [];
  const fnLine = summary.find((l) => l.startsWith("- Functions: "));
  const stated = fnLine ? Number(/Functions: (\d+)/.exec(fnLine)[1]) : NaN;
  const fnSection = section(text, "## Functions");
  const fnRows = fnSection ? bodyRows(fnSection).length : 0;
  if (!fnSection) fail("functions", "no Functions section");
  if (fnRows !== stated) fail("functions", `${fnRows} rows but the Summary states ${stated}`);
  if (!(fnRows >= MIN_FUNCTIONS)) fail("functions", `${fnRows} rows, below the floor ${MIN_FUNCTIONS}`);
  const headings = (fnSection || []).filter((l) => l.startsWith("### "));
  for (const file of expectedFiles()) {
    const n = headings.filter((h) => h.startsWith(`### \`${file}\` (`)).length;
    if (n !== 1) fail("functions", `file ${file} has ${n} headings (want 1)`);
  }
  if (!summary.some((l) => /parse failures: 0\./.test(l))) fail("functions", "the Summary does not report 0 parse failures");

  // routes
  const routeSection = section(text, "## Routes");
  const rows = routeSection ? bodyRows(routeSection).map(cells) : [];
  if (!routeSection) fail("routes", "no Routes section");
  const byKey = new Map();
  for (const c of rows) {
    const key = `${c[0]} ${unquote(c[1])}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(c);
  }
  const registryKeys = registryKeysFromSource();
  for (const key of registryKeys) {
    const n = (byKey.get(key) || []).length;
    if (n !== 1) fail("routes", `registry route ${key} appears ${n} times (want exactly 1)`);
  }
  const registrations = registrationCountFromSource();
  if (rows.length !== registrations) fail("routes", `${rows.length} route rows but server/index.js has ${registrations} app.<verb>( registrations`);
  const unknownCells = rows.filter((c) => c[3].startsWith("unknown")).length;
  const unknownLine = summary.find((l) => l.startsWith("- Permissions: "));
  const unknownStated = unknownLine ? Number(/unknown for (\d+)/.exec(unknownLine)?.[1]) : NaN;
  if (unknownCells !== unknownStated) fail("routes", `${unknownCells} "unknown" permission cells but the Summary states ${unknownStated}`);
  const registrySet = new Set(registryKeys);
  let compared = 0;
  for (const want of UID1620_EXPECTED_ROUTE_POLICY) {
    if (!registrySet.has(want.key)) continue;
    const row = (byKey.get(want.key) || [])[0];
    if (!row) continue;   // already failed above
    compared += 1;
    const cell = row[3];
    if (want.authorityClass === "capability") {
      const m = /^capability: (?:any of )?([A-Za-z, ]+?)(?: \+ ownership \(.*\))?$/.exec(cell);
      const got = m ? m[1].split(",").map((s) => s.trim()).sort() : null;
      const exp = [...want.capabilities].sort();
      if (!got || got.join(",") !== exp.join(",")) fail("permissions", `${want.key}: map says "${cell}", oracle says capability ${exp.join(", ")}`);
    } else if (!cell.startsWith(want.authorityClass)) {
      fail("permissions", `${want.key}: map says "${cell}", oracle says ${want.authorityClass}`);
    }
  }
  if (compared === 0) fail("permissions", "no route was compared with the oracle");
  grade.lastStats = { functions: fnRows, routes: rows.length, registryKeys: registryKeys.length, registrations, oracleCompared: compared,
    oracleRows: UID1620_EXPECTED_ROUTE_POLICY.length, unknown: unknownCells };

  // stores
  const storeSection = section(text, "## Data stores") || [];
  const routeStores = new Map([...byKey].map(([k, list]) => [k, list.map((c) => c[4]).join(" ")]));
  for (const store of KNOWN_STORES) {
    const at = storeSection.map((l, i) => (l === `#### \`${store}\`` ? i : -1)).filter((i) => i >= 0);
    if (at.length !== 1) { fail("stores", `${store} has ${at.length} sections (want 1)`); continue; }
    const block = storeSection.slice(at[0] + 1, at[0] + 8);
    const writers = block.find((l) => l.startsWith("- Writer functions ("));
    const routes = block.find((l) => l.startsWith("- Writing routes ("));
    const nWriters = writers ? Number(/\((\d+)\)/.exec(writers)[1]) : 0;
    const nRoutes = routes ? Number(/\((\d+)\)/.exec(routes)[1]) : 0;
    if (!(nWriters >= 1)) fail("stores", `${store}: ${nWriters} writer functions (want >= 1)`);
    if (!(nRoutes >= 1)) fail("stores", `${store}: ${nRoutes} writing routes (want >= 1)`);
    const listed = routes ? [...routes.matchAll(/`([A-Z]+ [^`]+)`/g)].map((m) => m[1]) : [];
    if (listed.length !== nRoutes) fail("stores", `${store}: says ${nRoutes} writing routes but lists ${listed.length}`);
    for (const key of listed) {
      if (!(routeStores.get(key) || "").includes(`\`${store}\``)) fail("stores", `${store} lists ${key}, whose route row does not name it`);
    }
  }
  return failures;
}

// ── mutants ─────────────────────────────────────────────────────────────────────────────────────────
function applyEdit(source, find, replace, label) {
  const count = source.split(find).length - 1;
  if (count !== 1) throw new Error(`mutant ${label}: the edit's anchor matches ${count} times (want exactly 1)`);
  const mutated = source.replace(find, replace);
  if (mutated === source) throw new Error(`mutant ${label}: the edit changed nothing`);
  return mutated;
}
const rowFor = (text, method, p) => normalizeEol(text).split("\n").find((l) => l.startsWith(`| ${method} | \`${p}\` |`));
const TEXT_MUTANTS = [
  { id: "M1", label: "drop the route row POST /integrations/odoo/closing-signoffs",
    apply: (t) => { const row = rowFor(t, "POST", "/integrations/odoo/closing-signoffs"); return applyEdit(t, `${row}\n`, "", "M1"); } },
  { id: "M2", label: "duplicate the route row PUT /integrations/odoo/accounts/:id",
    apply: (t) => { const row = rowFor(t, "PUT", "/integrations/odoo/accounts/:id"); return applyEdit(t, `${row}\n`, `${row}\n${row}\n`, "M2"); } },
  { id: "M3", label: "blank the writing routes of accounts.json",
    apply: (t) => {
      const lines = t.split("\n");
      const at = lines.indexOf("#### `accounts.json`");
      const i = lines.findIndex((l, j) => j > at && l.startsWith("- Writing routes ("));
      return applyEdit(t, `${lines[i]}\n`, "- Writing routes (0): none\n", "M3");
    } },
  { id: "M4", label: "change DELETE /integrations/odoo/roles/:key from manageRoles to manageMembers",
    apply: (t) => {
      const row = rowFor(t, "DELETE", "/integrations/odoo/roles/:key");
      return applyEdit(t, row, applyEdit(row, "capability: manageRoles", "capability: manageMembers", "M4"), "M4");
    } },
];
const SOURCE_MUTANTS = [
  { id: "G1", label: "generator: route order made unstable (must break determinism)", runs: 2,
    find: `const sortedRoutes = routes.slice().sort(byKeys((r) => r.pathShown, "method", "file", "line"));`,
    replace: `const sortedRoutes = routes.slice().sort(() => Math.random() - 0.5);` },
  { id: "G2", label: "generator: shared/ dropped from the file list", runs: 1,
    find: "    if (name.endsWith(\".mjs\")) files.push(`shared/${name}`);",
    replace: "    if (false && name.endsWith(\".mjs\")) files.push(`shared/${name}`);" },
  { id: "G3", label: "generator: parametric writers disabled", runs: 1,
    find: "  for (const w of allWrites) for (const r of w.target) addParamWrite(r);",
    replace: "  // mutant G3: no parametric writer is ever seeded" },
];

// ── main ────────────────────────────────────────────────────────────────────────────────────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "code-map-check-"));
let exitCode = 1;
try {
  const out1 = path.join(TMP, "run1.md");
  const out2 = path.join(TMP, "run2.md");
  const r1 = runGenerator(GENERATOR, out1);
  const r2 = runGenerator(GENERATOR, out2);
  if (!r1.ok || !r2.ok) throw new Error(`the generator failed: ${r1.status}/${r2.status} ${r1.stderr || r2.stderr}`);
  const text1 = fs.readFileSync(out1, "utf8");
  const text2 = fs.readFileSync(out2, "utf8");
  console.log(`generator: ${r1.stdout.replace(/^code-map: wrote .*?: (?=\d+ files)/, "")}`);
  console.log(`determinism: run 1 sha256 ${sha(text1)} (${Buffer.byteLength(text1)} bytes), run 2 sha256 ${sha(text2)} (${Buffer.byteLength(text2)} bytes): ${text1 === text2 ? "byte-identical" : "DIFFERENT"}`);
  const committed = path.join(ROOT, "docs", "code-map.md");
  if (fs.existsSync(committed)) {
    const current = normalizeEol(fs.readFileSync(committed, "utf8")) === normalizeEol(text1);
    console.log(`docs/code-map.md: ${current ? "current (matches this tree, line endings aside)" : "STALE: run npm run map"}`);
  } else console.log("docs/code-map.md: absent (run npm run map)");

  const base = grade(text1, text2);
  const s = grade.lastStats;
  console.log(`baseline: ${base.length ? `FAIL (${base.length})` : "PASS"}  [${s.functions} function rows (floor ${MIN_FUNCTIONS}); ${s.routes} route rows `
    + `= ${s.registrations} registrations; ${s.registryKeys} registry keys each once; permissions compared with the oracle for `
    + `${s.oracleCompared} of its ${s.oracleRows} rows; ${s.unknown} unknown; ${KNOWN_STORES.length} known stores]`);
  for (const f of base) console.log(`  - ${f}`);
  if (base.length) throw new Error("baseline failed; mutants not run (a mutant graded against a failing baseline proves nothing)");

  let survived = 0;
  const eol = /\r\n/.test(text1) ? "\r\n" : "\n";
  for (const m of TEXT_MUTANTS) {
    const mutated = m.apply(normalizeEol(text1)).replace(/\n/g, eol);
    const f = grade(mutated, mutated);
    if (!f.length) survived += 1;
    console.log(`  [${f.length ? "KILLED" : "SURVIVED"}] ${m.id} ${m.label}${f.length ? ` -> ${f[0]}` : ""}`);
  }
  const source = fs.readFileSync(GENERATOR, "utf8");
  for (const m of SOURCE_MUTANTS) {
    const script = path.join(TMP, `mutant-${m.id}.mjs`);
    fs.writeFileSync(script, applyEdit(normalizeEol(source), m.find, m.replace, m.id));
    const outs = [];
    for (let i = 0; i < m.runs; i += 1) {
      const o = path.join(TMP, `mutant-${m.id}-${i}.md`);
      const r = runGenerator(script, o);
      if (!r.ok) throw new Error(`mutant ${m.id} did not run: ${r.stderr}`);
      outs.push(fs.readFileSync(o, "utf8"));
    }
    const f = grade(outs[0], outs[1] ?? outs[0]);
    if (!f.length) survived += 1;
    console.log(`  [${f.length ? "KILLED" : "SURVIVED"}] ${m.id} ${m.label}${f.length ? ` -> ${f[0]}${f.length > 1 ? ` (+${f.length - 1} more)` : ""}` : ""}`);
  }
  const total = TEXT_MUTANTS.length + SOURCE_MUTANTS.length;
  console.log(`RESULT: ${survived ? "FAIL" : "PASS"} (baseline PASS; ${total - survived}/${total} mutants killed)`);
  exitCode = survived ? 1 : 0;
} catch (error) {
  console.log(`RESULT: FAIL (${error.message})`);
  exitCode = 1;
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
process.exit(exitCode);
