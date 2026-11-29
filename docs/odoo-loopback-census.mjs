// CENSUS: every docs/ script that sets ODOO_URL passes it through the one shared loopback check (F1, new CRM
// round 1a audit). Static, over the files ON DISK under docs/ (tracked or not: a naive `node docs/*.mjs` loop
// runs untracked files too), parsed, not grepped.
//
// Rules, per file (docs/lib/ holds the check itself and is not graded):
//   R1  a file that SETS ODOO_URL (an object key, a variable, or an assignment to `<x>.ODOO_URL`) imports
//       loopbackOdooUrl from docs/lib/odoo-loopback.mjs;
//   R2  every value it sets is a direct call to loopbackOdooUrl(...). The one exception is an assignment on a
//       line carrying the marker "odoo-loopback: restores the caller's own value" (putting back what the
//       caller had, after the run);
//   R3  no string in any docs/ script names a path inside a user's home folder (C:\Users\..., /home/...,
//       /Users/...). The script that reached production read a .env from exactly such a path.
// Plus the check's own behaviour, and CONTROLS that plant each defect in memory and require it caught, so this
// census cannot pass by being blind.
//
// Run: node docs/odoo-loopback-census.mjs        Env: CENSUS_APP (tree to grade; default this repo)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CENSUS_APP || path.join(HERE, ".."));
const require = createRequire(path.join(APP, "package.json"));
const { parse } = require("@babel/parser");
const RESTORE_MARKER = "odoo-loopback: restores the caller's own value";
const CHECK_MODULE = "docs/lib/odoo-loopback.mjs";
const HOME_PATH = /(?:^|["'`\s(])(?:[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]|\/home\/[^/\s]+\/|\/Users\/[^/\s]+\/)/;

const rows = [];
const check = (name, want, got) => { const ok = JSON.stringify(want) === JSON.stringify(got); rows.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}: want=${JSON.stringify(want)} got=${JSON.stringify(got)}`); };

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const key of Object.keys(node)) {
    if (["loc", "leadingComments", "trailingComments", "innerComments", "extra"].includes(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c, visit));
    else if (v && typeof v.type === "string") walk(v, visit);
  }
}
const isName = (n) => Boolean(n) && ((n.type === "Identifier" && n.name === "ODOO_URL") || (n.type === "StringLiteral" && n.value === "ODOO_URL"));
const isCheckCall = (n) => Boolean(n) && n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "loopbackOdooUrl";

// One file's findings: [] when clean.
export function gradeFile(rel, source) {
  const src = source.replace(/\r\n/g, "\n");
  let ast;
  try { ast = parse(src, { sourceType: "module", plugins: ["jsx", "topLevelAwait"], errorRecovery: false }); }
  catch (e) { return [`${rel}: does not parse (${e.message})`]; }
  const lines = src.split("\n");
  const findings = [];
  const sets = [];
  walk(ast.program, (n) => {
    if (n.type === "ObjectProperty" && !n.computed && isName(n.key)) sets.push({ line: n.loc.start.line, value: n.shorthand ? null : n.value });
    else if (n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.id.name === "ODOO_URL" && n.init) sets.push({ line: n.loc.start.line, value: n.init });
    else if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression" && isName(n.left.property)) {
      if (!(lines[n.loc.start.line - 1] || "").includes(RESTORE_MARKER)) sets.push({ line: n.loc.start.line, value: n.right });
    }
    if (n.type === "StringLiteral" && HOME_PATH.test(` ${n.value}`)) findings.push(`${rel}:${n.loc.start.line}: R3 names a path in a user's home folder: ${JSON.stringify(n.value.slice(0, 80))}`);
    if (n.type === "TemplateElement" && HOME_PATH.test(` ${n.value.raw}`)) findings.push(`${rel}:${n.loc.start.line}: R3 names a path in a user's home folder: ${JSON.stringify(n.value.raw.slice(0, 80))}`);
  });
  if (sets.length) {
    const wantSpec = path.posix.relative(path.posix.dirname(rel), CHECK_MODULE);
    const imported = ast.program.body.some((s) => s.type === "ImportDeclaration"
      && path.posix.normalize(path.posix.join(path.posix.dirname(rel), s.source.value)) === CHECK_MODULE
      && s.specifiers.some((sp) => sp.type === "ImportSpecifier" && sp.imported.name === "loopbackOdooUrl" && sp.local.name === "loopbackOdooUrl"));
    if (!imported) findings.push(`${rel}: R1 sets ODOO_URL but does not import loopbackOdooUrl from ${wantSpec.startsWith(".") ? wantSpec : `./${wantSpec}`}`);
    for (const s of sets) if (!isCheckCall(s.value)) findings.push(`${rel}:${s.line}: R2 sets ODOO_URL without loopbackOdooUrl(...)`);
  }
  return findings;
}

function docsFiles(root) {
  const out = [];
  const stack = [path.join(root, "docs")];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { stack.push(full); continue; }
      if (!e.name.endsWith(".mjs")) continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (rel.startsWith("docs/lib/")) continue;
      out.push({ rel, source: fs.readFileSync(full, "utf8") });
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}
const gradeAll = (files) => files.flatMap((f) => gradeFile(f.rel, f.source));

// ── the tree ─────────────────────────────────────────────────────────────────────────────────────────
const files = docsFiles(APP);
const setters = files.filter((f) => /ODOO_URL/.test(f.source) && gradeFile(f.rel, f.source.replace(/loopbackOdooUrl\(/g, "(")).some((x) => /R2/.test(x)));
const findings = gradeAll(files);
for (const f of findings) console.log(`  ${f}`);
check(`every docs/ script that sets ODOO_URL applies the shared loopback check (${setters.length} scripts set it)`, [], findings.filter((f) => /R1|R2|parse/.test(f)));
check("no docs/ script names a path in a user's home folder", [], findings.filter((f) => /R3/.test(f)));
check("the census found the setters at all (a census that sees none grades nothing)", true, setters.length >= 50);
check("the script that read a production .env is gone", false, fs.existsSync(path.join(APP, "docs", "rbac-fixture-dump.mjs")));

// ── the check itself ─────────────────────────────────────────────────────────────────────────────────
// On a tree without the module (the base) these rows FAIL rather than crash the census.
const absent = () => { throw new Error("module absent"); };
const { loopbackOdooUrl, isLoopbackOdooUrl } = await import(pathToFileURL(path.join(APP, CHECK_MODULE)).href)
  .catch(() => ({ loopbackOdooUrl: absent, isLoopbackOdooUrl: () => "module absent" }));
const ACCEPT = ["http://127.0.0.1:9", "http://127.0.0.2:5/x", "http://localhost:1", "http://[::1]:3", "http://127.0.0.1:1/144.21.58.183"];
const REFUSE = ["http://144.21.58.183:8069", "https://testodoo.kozman.co", "http://127.0.0.1.evil.test", "http://localhost.evil",
  "http://128.0.0.1", "ftp://127.0.0.1", "http://user@144.21.58.183/127.0.0.1", "", undefined, "not a url"];
check("the check accepts loopback addresses (127.0.0.0/8, localhost, ::1), including a test host named in the PATH", ACCEPT.map(() => true), ACCEPT.map((u) => isLoopbackOdooUrl(u)));
check("the check refuses every non-loopback, unset or malformed address", REFUSE.map(() => false), REFUSE.map((u) => isLoopbackOdooUrl(u)));
check("loopbackOdooUrl throws its refusal on a refused address (before anything can use it)", REFUSE.map(() => "refused"),
  REFUSE.map((u) => { try { loopbackOdooUrl(u); return "returned"; } catch (e) { return /^\[odoo-loopback\] refused ODOO_URL/.test(e.message) ? "refused" : e.message; } }));

// ── controls: each defect, planted in memory, must be caught ─────────────────────────────────────────
const probe = (rel, source) => gradeFile(rel, source);
check("CONTROL 1: a new script setting a non-loopback ODOO_URL with no check is caught (R1 and R2)",
  [true, true], (() => { const f = probe("docs/planted-a.mjs", 'const env = { ODOO_URL: "http://144.21.58.183:8069" };\n'); return [f.some((x) => /R1/.test(x)), f.some((x) => /R2/.test(x))]; })());
check("CONTROL 2: a script that imports the check but leaves one site unwrapped is caught (R2)",
  true, probe("docs/planted-b.mjs", 'import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";\nconst a = { ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1") };\nprocess.env.ODOO_URL = "http://144.21.58.183:8069";\n').some((x) => /R2/.test(x)));
check("CONTROL 3: a hard-coded home-folder path, the shape F1 used, is caught (R3)",
  // Assembled from parts, so this file's own source does not carry the shape it plants.
  true, probe("docs/planted-c.mjs", `const ROOT = "${["C:", "Users", "Someone", "OneDrive", "Desktop", "dashboard"].join("/")}";\n`).some((x) => /R3/.test(x)));
const real = files.find((f) => f.rel === "docs/crm-r1a-matrix.mjs") || files.find((f) => /loopbackOdooUrl\(/.test(f.source));
check("CONTROL 4: stripping the check from a real script is caught", true,
  Boolean(real) && probe(real.rel, real.source.replace(/loopbackOdooUrl\(([^()]*(?:\([^()]*\)[^()]*)*)\)/, "$1")).some((x) => /R2/.test(x)));
check("CONTROL 5: a shorthand `{ ODOO_URL }` property counts as unwrapped", true,
  probe("docs/planted-d.mjs", 'import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";\nconst ODOO_URL = loopbackOdooUrl("http://127.0.0.1:1");\nconst env = { ODOO_URL };\n').some((x) => /R2/.test(x)));
check("CONTROL 6: an import from the wrong module does not count", true,
  probe("docs/planted-e.mjs", 'import { loopbackOdooUrl } from "./somewhere-else.mjs";\nconst env = { ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1") };\n').some((x) => /R1/.test(x)));

const failed = rows.filter((r) => !r.ok).length;
console.log(`\nodoo-loopback census: ${rows.length - failed}/${rows.length} passed  (APP=${APP}, ${files.length} docs scripts graded)`);
process.exit(failed ? 1 : 0);
