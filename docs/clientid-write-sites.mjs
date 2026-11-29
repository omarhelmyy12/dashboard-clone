// FIELD-OUTWARD enumeration of every place `account.clientId` can be assigned — an AST WALK.
//
// WHY THIS EXISTS. R-8b claimed the tenancy-key class was "closed at the consumer". The consumer was
// itself an ENUMERATED LIST — four routes named in a brief, one of which turned out not to bind at all
// and one of which was missing. A gate on the routes that write a field is a list of routes; a gate on
// the write itself is a property. This file is how the property is checked.
//
// WHY IT IS NOT A REGEX ANY MORE. The first version was a line-by-line regex sweep. Measured against six
// ways to write the field, it caught TWO:
//
//     account.clientId = v                        detected
//     a.clientId = v                              detected
//     account["clientId"] = v                     MISSED
//     Object.assign(account, { clientId: v })     MISSED
//     const k = "clientId"; account[k] = v        MISSED
//     Object.assign(account, JSON.parse(...))     MISSED
//
// The invariant held while being enforced by a detector blind to four of the six ways to break it.
// `docs/clientid-bypass-forms.mjs` re-runs that measurement against whatever this file currently is —
// a detector that has only ever returned a clean answer is indistinguishable from one that cannot find
// anything, so the coverage is measured rather than asserted.
//
// Run: node docs/clientid-write-sites.mjs      Exit 0 only if the control passed AND the invariant holds.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
const traverse = _traverse.default || _traverse;

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const FIELD = "clientId";
const BINDER = "bindClientCompany";

const FILES = [];
(function walk(dir, depth = 0) {
  if (depth > 4) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "dist") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1);
    else if (/\.(js|jsx|mjs)$/.test(e.name)) FILES.push(p);
  }
})(ROOT);

// NOT EVERY `clientId` IS THE TENANCY KEY. Three unrelated fields share the name: `AZURE_CLIENT_ID`
// (an OAuth id), a project/engagement `clientId` (a res.partner id on a PROJECT record), and
// `account.clientId`. Only writes onto an ACCOUNT are governed, and account-ness is judged by the
// object's other properties rather than by the variable's name — a one-letter `a` is still an account.
const ACCOUNT_KEYS = new Set(["roleKey", "passwordHash", "inviteToken", "allowedPages", "portalCategories", "invitedBy"]);
const ACCOUNTISH = /^(account|acct|a|next|target)$/;

const findings = [];
let parseFailures = 0;

for (const file of FILES) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const src = fs.readFileSync(file, "utf8");
  if (!src.includes(FIELD) && !src.includes("Object.assign")) continue;
  let ast;
  try {
    ast = parse(src, { sourceType: "unambiguous", plugins: ["jsx"], errorRecovery: true });
  } catch { parseFailures++; continue; }

  const add = (node, kind, text) =>
    findings.push({ file: rel, line: node.loc ? node.loc.start.line : 0, kind, text: text.slice(0, 92) });

  traverse(ast, {
    // FORM 1/2/3/5 — assignment to a member expression whose property resolves to `clientId`.
    AssignmentExpression(p) {
      const left = p.node.left;
      if (left.type !== "MemberExpression") return;
      let prop = null;
      if (!left.computed && left.property.type === "Identifier") prop = left.property.name;
      else if (left.computed && left.property.type === "StringLiteral") prop = left.property.value;   // form 3
      else if (left.computed && left.property.type === "Identifier") {
        // form 5 — a variable holding the key. Resolve it through the binding when it is a const string.
        const b = p.scope.getBinding(left.property.name);
        const init = b && b.path.node && b.path.node.init;
        if (init && init.type === "StringLiteral") prop = init.value;
        else prop = "<computed>";   // unresolvable: reported rather than assumed harmless
      }
      if (prop !== FIELD && prop !== "<computed>") return;
      const objName = left.object.type === "Identifier" ? left.object.name : "";
      if (prop === "<computed>" && !ACCOUNTISH.test(objName)) return;
      // AN UNRESOLVABLE COMPUTED KEY IS NOT A BYPASS AND IS NOT NOTHING. `a[f] = clean` in a
      // field-neutralisation loop cannot be proven safe by this walk — `f` could be anything at
      // runtime — but treating it as a violation would mean the invariant can never be green while
      // any such loop exists, and an invariant that cannot be satisfied gets switched off. It is
      // reported separately: visible, counted, and not a failure. Form 5 (`const k = "clientId"`)
      // is NOT in this bucket — a const string binding resolves above and is a real bypass.
      add(p.node, prop === FIELD ? "assign" : "unverifiable", src.slice(p.node.start, p.node.end));
    },

    // FORM 4 — `Object.assign(target, { clientId: v })`, and the OPAQUE case where the source is not an
    // object literal so its keys cannot be read at all.
    CallExpression(p) {
      const c = p.node.callee;
      const isAssign = c.type === "MemberExpression" && !c.computed
        && c.object.type === "Identifier" && c.object.name === "Object"
        && c.property.type === "Identifier" && c.property.name === "assign";
      if (!isAssign) return;
      const [target, ...sources] = p.node.arguments;
      const targetName = target && target.type === "Identifier" ? target.name : "";
      for (const s of sources) {
        if (s.type === "ObjectExpression") {
          const hit = s.properties.some((pr) =>
            (pr.type === "ObjectProperty" || pr.type === "Property")
            && ((pr.key.type === "Identifier" && pr.key.name === FIELD) || (pr.key.type === "StringLiteral" && pr.key.value === FIELD)));
          if (hit) add(p.node, "assign", src.slice(p.node.start, p.node.end));
        } else if (ACCOUNTISH.test(targetName)) {
          // FORM 6 — the source is a call, a spread, an identifier: its keys are not statically knowable.
          // Reported as OPAQUE rather than passed over. An unreadable write onto an account-shaped target
          // is exactly the thing this invariant cannot verify, so it must be visible, not silent.
          add(p.node, "opaque", src.slice(p.node.start, p.node.end));
        }
      }
    },

    // Object literals that CREATE an account carrying the field.
    ObjectProperty(p) {
      const k = p.node.key;
      const name = k.type === "Identifier" ? k.name : k.type === "StringLiteral" ? k.value : null;
      if (name !== FIELD) return;
      // THE AUDIT'S OWN FALSE POSITIVE, avoided: `const { clientId, ...rest } = x` is a destructuring
      // OMIT, not a write. An ObjectProperty inside an ObjectPattern is a read of the source, and
      // counting it as a write would flag the safest way to strip the field.
      if (p.findParent((x) => x.isObjectPattern())) return;
      const obj = p.parentPath.node;
      if (obj.type !== "ObjectExpression") return;
      // `clientId: null` is an INITIALISATION to the fail-closed default, not a bind: a literal null
      // cannot associate an account with a company. Exactly the literal, nothing wider — so
      // `clientId: someVariable` is still a bind.
      const v = p.node.value;
      if (v.type === "NullLiteral") return;
      // A SERIALISER IS NOT A WRITE. `clientId: a.clientId ?? null` inside publicAccount reads the
      // field and ships it outward; flagging it would make every response shape a bypass. The test is
      // whether the VALUE reads the same field — not the variable it is read from, which differs.
      const readsSameField = (n) =>
        (n.type === "MemberExpression" && !n.computed && n.property.type === "Identifier" && n.property.name === FIELD)
        || (n.type === "LogicalExpression" && (readsSameField(n.left) || readsSameField(n.right)))
        || (n.type === "ConditionalExpression" && (readsSameField(n.test) || readsSameField(n.consequent) || readsSameField(n.alternate)));
      if (readsSameField(v)) return;
      const keys = obj.properties.map((pr) => (pr.key && (pr.key.name || pr.key.value)) || "").filter(Boolean);
      if (!keys.some((x) => ACCOUNT_KEYS.has(x))) return;   // not an account-shaped literal
      add(p.node, "assign", src.slice(obj.start, Math.min(obj.end, obj.start + 92)));
    },
  });
}

console.log("=== 1. CONTROL — can the walk parse and find anything? ===");
console.log(`  files walked   : ${FILES.length}`);
console.log(`  parse failures : ${parseFailures}`);
console.log(`  findings       : ${findings.length}`);
if (parseFailures > 0) { console.log("  ABORT: a file failed to parse — coverage is incomplete and a clean result would be false."); process.exit(2); }
if (findings.length === 0) { console.log("  ABORT: found nothing at all. A walk that finds no assignment cannot distinguish"); console.log("         'no bypass' from 'the visitor is broken'."); process.exit(2); }
console.log("  CONTROL PASSED — the walk parses every file and finds assignments.");

const SERVER = findings.filter((f) => f.file.startsWith("server/"));
const OTHER = findings.filter((f) => !f.file.startsWith("server/"));
console.log("");
console.log(`=== 2. SERVER — the only findings that can persist to accounts.json (${SERVER.length}) ===`);
for (const f of SERVER) console.log(`  ${f.kind.padEnd(15)} ${f.file}:${f.line}  ${f.text}`);
console.log("");
console.log(`=== 3. CLIENT / HARNESS — request bodies, UI state and fixtures (${OTHER.length}) ===`);
for (const f of OTHER.slice(0, 8)) console.log(`  ${f.kind.padEnd(15)} ${f.file}:${f.line}  ${f.text}`);
if (OTHER.length > 8) console.log(`  … and ${OTHER.length - 8} more`);

// ── the invariant ─────────────────────────────────────────────────────────────────────────────────
const serverSrc = fs.readFileSync(path.join(ROOT, "server/index.js"), "utf8");
const bStart = serverSrc.indexOf(`async function ${BINDER}`);
const bLines = bStart === -1 ? [0, 0]
  : [serverSrc.slice(0, bStart).split("\n").length,
     serverSrc.slice(0, serverSrc.indexOf("\n}", bStart) + 2).split("\n").length];
const serverBinds = SERVER.filter((f) => f.kind !== "unverifiable");
const serverUnverifiable = SERVER.filter((f) => f.kind === "unverifiable");
const outside = serverBinds.filter((f) => f.line < bLines[0] || f.line > bLines[1]);

console.log("");
console.log("=== 4. THE INVARIANT — exactly one gated write path ===");
console.log(`  binder ${BINDER} : ${bStart === -1 ? "NOT FOUND" : `lines ${bLines[0]}-${bLines[1]}`}`);
console.log(`  server findings outside it : ${outside.length}`);
for (const f of outside) console.log(`    BYPASS (${f.kind})  ${f.file}:${f.line}  ${f.text}`);
console.log("");
console.log(`  UNVERIFIABLE computed keys (reported, not failures): ${serverUnverifiable.length}`);
for (const f of serverUnverifiable) console.log(`    ?  ${f.file}:${f.line}  ${f.text}`);
console.log("  These are writes whose key is a runtime value. The walk cannot prove they are not");
console.log("  clientId; it can only show you where they are. That is a stated limit, not coverage.");

const ok = bStart !== -1 && outside.length === 0;
console.log("");
console.log(ok
  ? `INVARIANT HOLDS — every server-side ${FIELD} write goes through ${BINDER}.`
  : `INVARIANT VIOLATED — ${bStart === -1 ? "the binder does not exist" : `${outside.length} finding(s) outside ${BINDER}`}.`);
process.exit(ok ? 0 : 1);
