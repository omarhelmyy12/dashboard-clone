// MUTATION GRADING for the write backstop. The brief: "Removing the backstop must turn a row red, alone."
// Each mutant changes ONE thing on a byte-verified copy of the tree, then the matrix runs against that copy
// (fix side only). Predictions are written BEFORE the run, by class.
//
// The decision has five tests after "which route layer will the router dispatch to?" — no route layer,
// app.route().all(), a non-string path, an undeclared key, a second registration — plus WHO it applies to.
// Every test has a mutant that removes it alone, and the matrix has a row that only that test refuses, so a
// test that turned nothing red would be decorative:
//   declared-check-dropped  — F4/F5/F9 (visible undeclared routes), P1, S1 and C1 escape; nothing else does
//   uniqueness-dropped      — only the duplicates S2, S3, S6
//   all-check-dropped       — only S8, a route.all() that REPLACED its declared registration
//   path-type-check-dropped — only S4, the one-element array that stringifies to a declared key
//   old-method-test         — only S7: the pushed check read route.methods[verb], which a route.all() does
//                             not carry, so it looked PAST that layer to the declared one behind it
//   anonymous-exempt / client-exempt — only P1 and VP / only C1: the populations the pushed backstop skipped
// And the two checks the verb round added (the independent audit at fd28a85):
//   verbs-enumerated        — the write set as the four verbs it was: every verb row (V1-V5, VP, D1-D5), and
//                             the startup flag for the SEARCH registration, go red. NOT the made-up-method
//                             rows: Node refuses those before Express on every tree, whatever this code says.
//                             Some verb rows go red on their CODE row only (a scoped account's SEARCH at a path
//                             the read allowlist does not list meets the read check instead, 403 SCOPE_FORBIDDEN),
//                             and some on the CANARY row too (the read allowlist matches PATHS, not methods, so a
//                             SEARCH at personal-tasks, support/tickets or closing-signoffs reaches the rogue).
//   head-skipped            — HEAD skips the read check again: only H1 (the GET handler runs for the HEAD).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.env.DDW_APP || path.join(HERE, ".."));
const MATRIX = path.join(HERE, "default-deny-writes-matrix.mjs");
const LF = String.fromCharCode(10), CRLF = String.fromCharCode(13, 10);
const VERB_ROWS = ["D1", "D2", "D3", "D4", "D5", "V1", "V2", "V3", "V4", "V5", "VP"];
const EVERY_REFUSAL = ["C1", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "M1", "P1", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", ...VERB_ROWS];
const GATE = "  if (isWriteMethod(req.method) && !firmWide) {";

const MUTANTS = [
  // Writes pass straight through, exactly as before this round. NOT "if (false) {": since the verb round,
  // anything past the write branch meets the READ check, so disabling the branch would grade writes as reads
  // (a scoped account's POST to notifications/read, not a read path, would be refused) — a different defect
  // from "no backstop", and the first run of this mutant said so by turning LEGIT and GAP red as well.
  { label: "backstop-removed", why: "The write half never runs — writes pass straight through, as before this round.",
    from: GATE, to: "  if (isWriteMethod(req.method)) return next();\n  if (false) {", predictClasses: EVERY_REFUSAL },
  { label: "declared-check-dropped", why: "Keep every other test, drop 'is that key DECLARED'.",
    from: "  if (!Object.prototype.hasOwnProperty.call(ROUTE_AUTHORITY, `${req.method} ${route.path}`)) return false;", to: "",
    predictClasses: ["C1", "F4", "F5", "F9", "P1", "S1", ...VERB_ROWS] },
  { label: "uniqueness-dropped", why: "Accept a declared key however many times it is registered.",
    from: "  return registrations === 1;", to: "  return true;", predictClasses: ["S2", "S3", "S6"] },
  { label: "all-check-dropped", why: "Treat a route.all() layer like any other.",
    from: "  if (route.methods._all) return false;", to: "", predictClasses: ["S8"] },
  { label: "path-type-check-dropped", why: "Let an array or RegExp path be keyed by its string form.",
    from: "  if (typeof route.path !== \"string\") return false;", to: "", predictClasses: ["S4"] },
  { label: "old-method-test", why: "The pushed check's method test: read route.methods[verb] instead of asking route._handlesMethod().",
    from: "    if (!layer.route || !layer.route._handlesMethod(req.method)) continue;",
    to: "    if (!layer.route || !layer.route.methods[req.method.toLowerCase()]) continue;", predictClasses: ["S7"] },
  { label: "anonymous-exempt", why: "The pushed exemption: a caller with no account skips the write check.",
    from: GATE, to: "  if (isWriteMethod(req.method) && !firmWide && role) {", predictClasses: ["P1", "VP"] },
  { label: "client-exempt", why: "The pushed exemption: a client skips the write check.",
    from: GATE, to: "  if (isWriteMethod(req.method) && !firmWide && role !== \"client\") {", predictClasses: ["C1"] },
  { label: "verbs-enumerated", why: "The write set as the four verbs it was, before the audit at fd28a85.",
    from: "const isWriteMethod = (method) => !READ_METHODS.has(method);",
    to: "const isWriteMethod = (method) => [\"POST\", \"PUT\", \"PATCH\", \"DELETE\"].includes(method);",
    predictClasses: ["FLAG", ...VERB_ROWS] },
  { label: "head-skipped", why: "HEAD skips the read check again, as OPTIONS does.",
    from: "  if (req.method === \"OPTIONS\") return next();", to: "  if (req.method === \"OPTIONS\" || req.method === \"HEAD\") return next();",
    predictClasses: ["H1"] },
  { label: "allow-everything", why: "The predicate answers yes to every write — an allowlist that allows all is no backstop.",
    from: "  const urlPath = req.baseUrl + req.path;", to: "  return true;\n  const urlPath = req.baseUrl + req.path;",
    predictClasses: EVERY_REFUSAL },
];

function removeCopy(dir) {
  try { execFileSync("cmd", ["/c", "rmdir", path.join(dir, "node_modules")], { stdio: "ignore" }); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
}
function mutatedCopy(label, m) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ddwm-${label}-`));
  for (const rel of ["server", "shared", "docs"]) fs.cpSync(path.join(SRC, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), path.join(SRC, "node_modules")], { stdio: "ignore" });
  const file = path.join(dir, "server/index.js");
  const original = fs.readFileSync(path.join(SRC, "server/index.js"), "utf8");
  if (fs.readFileSync(file, "utf8") !== original) throw new Error("the copy is not byte-identical before mutation");
  const eol = original.includes(CRLF) ? CRLF : LF;
  const from = m.from.split(LF).join(eol);
  const hits = original.split(from).length - 1;
  if (hits !== 1) return { dir, anchorMissed: hits };
  fs.writeFileSync(file, original.split(from).join(m.to.split(LF).join(eol)));
  return { dir, anchorMissed: 0 };
}

function redRows(app, port) {
  const out = path.join(os.tmpdir(), `ddwm-rows-${port}.json`);
  try {
    execFileSync(process.execPath, [MATRIX], {
      env: { ...process.env, DDW_APP: app, DDW_SKIP_BASE: "1", DDW_PORT: String(port), DDW_MOCK: String(port + 1), DDW_OUT: out },
      stdio: ["ignore", "pipe", "pipe"], timeout: 420000,
    });
  } catch { /* red rows exit non-zero, which is the point */ }
  if (!fs.existsSync(out)) return null;
  const { rows } = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.rmSync(out, { force: true });
  return rows.filter((r) => !r.ok);
}

console.log("BASELINE — the tree, unmutated:");
const base = redRows(SRC, 5560);
if (base === null) { console.error("COULD NOT LOOK: the matrix produced no rows"); process.exit(2); }
console.log(`  red rows: ${base.length}${base.length ? " " + JSON.stringify(base.map((r) => r.cls + " " + r.name)) : " (green, as required before any mutant means anything)"}\n`);
if (base.length) process.exit(2);

let killed = 0; let port = 5570;
for (const m of MUTANTS) {
  const { dir, anchorMissed } = mutatedCopy(m.label, m);
  if (anchorMissed) { console.log(`BROKEN   ${m.label}: anchor found ${anchorMissed} times — not a verdict`); removeCopy(dir); continue; }
  const red = redRows(dir, port); port += 10;
  const seen = [...new Set((red || []).map((r) => r.cls))].sort();
  const want = [...m.predictClasses].sort();
  const ok = red !== null && JSON.stringify(seen) === JSON.stringify(want);
  if (ok) killed += 1;
  console.log(`${ok ? "KILLED  " : "SURVIVED"} ${m.label} — ${m.why}`);
  console.log(`   predicted red classes ${JSON.stringify(want)}`);
  console.log(`   observed               ${JSON.stringify(seen)} (${(red || []).length} rows)`);
  removeCopy(dir);
}
console.log(`\n${killed}/${MUTANTS.length} mutants killed on their exact predicted classes`);
process.exit(killed === MUTANTS.length ? 0 : 1);
