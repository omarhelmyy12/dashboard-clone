// Ticket 1892 - the code map. READ-ONLY: `npm run map` writes docs/code-map.md and nothing else.
//
//   npm run map                                   writes <root>/docs/code-map.md
//   node tools/code-map.mjs --out <file> [--root <repo>]
//
// WHAT IT READS. server/*.mjs, server/index.js, shared/*.mjs, src/**/*.js and src/**/*.jsx, parsed with
// @babel/parser and walked with @babel/traverse (both already installed; nothing is added). It starts no
// server, binds no port, opens no network connection and NEVER imports server/index.js: importing that
// file boots the server. The only server modules it imports are server/route-authority-policy.mjs and
// server/route-authority-registration.mjs, which have no side effects on import. The route permissions
// come from THEIR code: the declaration list is read out of `routeAuthorityRegistry.define([...])` in
// server/index.js (it is not exported anywhere else), each entry is rebuilt through the real
// createRouteAuthorityRegistry().policy factory and passed to the real define(), and the permission shown
// for a route is what define() returns. installAndMeasureRouteAuthority() then measures the parsed route
// list against that registry, over stub layers whose handlers are never called.
//
// WHAT IT CANNOT SEE is written into the map's "Method and limits" section, next to the numbers it
// qualifies, so a reader of the map meets the limits before the tables.
//
// DETERMINISTIC. Every list is sorted with a plain code-unit comparison; nothing time-, host- or git-
// dependent is written. The line ending follows the checkout (package.json's), so a re-run on an unchanged
// tree reproduces the file byte for byte. docs/code-map-check.mjs asserts that.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = { root: null, out: null, explain: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root" && argv[i + 1]) opts.root = argv[++i];
    else if (arg === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (arg === "--explain" && argv[i + 1]) opts.explain = argv[++i];
    else {
      throw new Error(`code-map: unknown or incomplete argument "${arg}". Usage: node tools/code-map.mjs [--out <file>] [--root <repo>]`
        + ` | --explain "<METHOD> <path>" (prints why a route is shown writing each store; writes no file)`);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(opts.root || path.join(HERE, ".."));
const OUT = opts.out ? path.resolve(opts.out) : path.join(ROOT, "docs", "code-map.md");
// Loaded relative to the ROOT, so a copy of this script outside the tree (the check's mutants) still
// resolves the tree's own installed parser.
const requireFromRoot = createRequire(path.join(ROOT, "package.json"));
const { parse } = requireFromRoot("@babel/parser");
const traverseModule = requireFromRoot("@babel/traverse");
const traverse = traverseModule.default ?? traverseModule;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byKeys = (...keys) => (a, b) => {
  for (const key of keys) {
    const x = typeof key === "function" ? key(a) : a[key];
    const y = typeof key === "function" ? key(b) : b[key];
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
};

const ROUTE_VERBS = new Set(["get", "post", "put", "patch", "delete", "all", "head", "options"]);
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// Raw filesystem writes, by method name, with the index of the argument naming the path written.
const WRITE_PRIMS = new Map([
  ["writeFileSync", 0], ["appendFileSync", 0], ["renameSync", 1], ["copyFileSync", 1], ["unlinkSync", 0], ["rmSync", 0],
  ["writeFile", 0], ["appendFile", 0], ["rename", 1], ["copyFile", 1], ["unlink", 0], ["rm", 0],
]);
// A raw write is recognised only on these receivers (the names the server code uses for node:fs).
const FS_RECEIVERS = new Set(["fs", "fsApi", "fsp", "fsPromises", "fs.promises"]);
// Wrappers whose first argument IS the bound function (React.memo(function X ...), useCallback(fn, deps)).
const FN_WRAPPERS = new Set(["memo", "React.memo", "forwardRef", "React.forwardRef", "useCallback", "React.useCallback"]);

// ── file list ──────────────────────────────────────────────────────────────────────────────────────
function listSourceFiles() {
  const files = [];
  const skipped = [];
  const filesIn = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name);
  for (const name of filesIn("server")) {
    if (name.endsWith(".mjs") || name === "index.js") files.push(`server/${name}`);
    else if (/\.(c?js|jsx|ts)$/.test(name)) skipped.push(`server/${name}`);
  }
  for (const name of filesIn("shared")) {
    if (name.endsWith(".mjs")) files.push(`shared/${name}`);
    else if (/\.(c?js|jsx|ts)$/.test(name)) skipped.push(`shared/${name}`);
  }
  const walk = (dir) => {
    for (const d of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${d.name}`;
      if (d.isDirectory()) walk(rel);
      else if (d.isFile() && /\.(js|jsx)$/.test(d.name)) files.push(rel);
      else if (d.isFile() && /\.(mjs|cjs|ts|tsx)$/.test(d.name)) skipped.push(rel);
    }
  };
  walk("src");
  return { files: files.sort(cmp), skipped: skipped.sort(cmp) };
}

// ── global model ───────────────────────────────────────────────────────────────────────────────────
const defs = new Map();          // fnKey -> def
const objects = new Map();       // objKey -> Map(prop -> resolution)
const returnsOf = new Map();     // fnKey -> Map(prop -> resolution)   (a factory's returned object)
const exportsOf = new Map();     // file -> Map(name -> resolution)
const fileFacts = new Map();     // file -> facts
const storeConsts = [];          // { name, file, line, store }
const parseFailures = [];        // { file, message }
let registryFacts = null;        // { file, line, entries }

const moduleKey = (file) => `${file}:<module>`;

function staticProp(member) {
  if (!member.computed && member.property.type === "Identifier") return member.property.name;
  if (member.computed && member.property.type === "StringLiteral") return member.property.value;
  return null;
}
function keyName(node) {
  const key = node.key;
  if (!key) return "(anonymous)";
  if (key.type === "Identifier" && !node.computed) return key.name;
  if (key.type === "StringLiteral" || key.type === "NumericLiteral") return String(key.value);
  if (key.type === "PrivateName") return `#${key.id.name}`;
  return "[computed]";
}
function calleeText(node) {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const inner = calleeText(node.object);
    return inner ? `${inner}.${node.property.name}` : null;
  }
  return null;
}
const isFreezeCall = (node) => node?.type === "CallExpression" && calleeText(node.callee) === "Object.freeze" && node.arguments.length === 1;
const unwrapFreeze = (node) => (isFreezeCall(node) ? node.arguments[0] : node);
const isStaticLhs = (node) => node.type === "Identifier" || (node.type === "MemberExpression" && calleeText(node) !== null);
const isFunctionNode = (node) => Boolean(node) && ["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration", "ObjectMethod", "ClassMethod", "ClassPrivateMethod"].includes(node.type);

function renderParams(params, src) {
  const one = (p) => {
    if (!p) return "?";
    switch (p.type) {
      case "Identifier": return p.name;
      case "AssignmentPattern": return `${one(p.left)} = …`;
      case "RestElement": return `...${one(p.argument)}`;
      case "ObjectPattern": {
        const names = p.properties.map((q) => (q.type === "RestElement" ? `...${one(q.argument)}` : keyName(q)));
        return `{ ${names.slice(0, 4).join(", ")}${names.length > 4 ? ", …" : ""} }`;
      }
      case "ArrayPattern": return `[${p.elements.map((e) => (e ? one(e) : "")).join(", ")}]`;
      default: return src.slice(p.start, p.end);
    }
  };
  let text = params.map(one).join(", ");
  if (text.length > 70) text = `${text.slice(0, 67)}…`;
  return `(${text})`;
}

const NOT_DOC = /^\s*(eslint|istanbul|@ts-|prettier-ignore|global\s)/;
function cleanComment(run) {
  let text = run
    .filter((c) => !NOT_DOC.test(c.value))
    .map((c) => (c.type === "CommentBlock"
      ? c.value.split(/\r?\n/).map((l) => l.replace(/^\s*\*+ ?/, "")).join(" ")
      : c.value))
    .join(" ");
  text = text.replace(/[\u2500-\u257F]+/g, " ").replace(/(^|\s)[=\-*#~_]{3,}(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  // A sentence ends at . ! or ? followed by the end, or by a space and a capital, digit, quote or bracket.
  const sentence = /^(.{12,}?(?<!\b(?:e\.g|i\.e|vs|etc|cf|approx))[.!?])(?=$|\s+["'`(\[A-Z0-9])/.exec(text);
  let out = sentence ? sentence[1] : text;
  if (out.length > 180) out = `${out.slice(0, 177).replace(/\s+\S*$/, "")} …`;
  return out;
}
function nameWords(name) {
  const last = name.split(" > ").pop().split(".").pop();
  return last.replace(/^#/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_$]+/g, " ").trim().toLowerCase() || last;
}

// ── resolution records ─────────────────────────────────────────────────────────────────────────────
// { kind: "fn", key } | { kind: "import", from, source, imported } | { kind: "store", store, constName, file, line }
// | { kind: "param", fn, file, index, prop, name } | { kind: "object", key } | { kind: "callResult", callee }
// | { kind: "member", base, prop } | { kind: "fixedUnbuilt", key } | { kind: "string", value } | { kind: "global", name }
// | { kind: "unknown" }
const UNKNOWN = Object.freeze({ kind: "unknown" });

function collectFile(file, src) {
  let ast;
  try {
    ast = parse(src, { sourceType: "module", plugins: ["jsx"], errorRecovery: false });
  } catch (error) {
    parseFailures.push({ file, message: error.message });
    return;
  }
  const lines = src.split(/\r?\n/);
  const comments = (ast.comments || []).slice().sort((a, b) => a.start - b.start);
  const lastCommentEndingOn = new Map();
  comments.forEach((c, i) => lastCommentEndingOn.set(c.loc.end.line, i));
  const ownLine = (c) => lines[c.loc.start.line - 1].slice(0, c.loc.start.column).trim() === "";
  function leadingComment(anchorLine) {
    let i = lastCommentEndingOn.get(anchorLine - 1);
    if (i === undefined || !ownLine(comments[i])) return null;
    const run = [comments[i]];
    while (i > 0) {
      const prev = comments[i - 1];
      if (prev.loc.end.line < comments[i].loc.start.line - 1 || !ownLine(prev)) break;
      run.unshift(prev);
      i -= 1;
    }
    return cleanComment(run);
  }

  const facts = {
    file, refs: [], members: [], calls: [], writes: [], storeRefs: [], routes: [], uses: [],
    appOther: [], appMembers: new Map(), exportedLocal: new Set(), defKeys: [],
  };
  fileFacts.set(file, facts);
  exportsOf.set(file, new Map());
  defs.set(moduleKey(file), { key: moduleKey(file), file, module: true, qname: "<module>", params: [] });

  const fnKey = (node) => `${file}:${node.loc.start.line}:${node.loc.start.column}`;
  const objKey = (node) => `${file}:obj:${node.start}`;
  const defOfNode = new WeakMap();
  const pseudoDefs = new WeakMap();   // fn node -> { local, kind, anchorLine }
  const srcOf = (node) => src.slice(node.start, node.end);
  const shortSrc = (node) => { const t = srcOf(node).replace(/\s+/g, " "); return t.length > 60 ? `${t.slice(0, 57)}…` : t; };

  function ownerOf(p) {
    let q = p.parentPath;
    while (q) {
      if (q.isFunction() && defOfNode.has(q.node)) return defOfNode.get(q.node);
      q = q.parentPath;
    }
    return moduleKey(file);
  }

  // ── resolution against babel's lexical scopes ──
  function resolveIdent(name, scope, depth = 0) {
    const binding = scope.getBinding(name);
    if (!binding) return { kind: "global", name };
    return resolveBinding(binding, depth);
  }
  function resolveBinding(binding, depth) {
    if (depth > 8) return UNKNOWN;
    const bp = binding.path;
    if (binding.kind === "module") {
      const spec = bp.node;
      const imported = spec.type === "ImportDefaultSpecifier" ? "default"
        : spec.type === "ImportNamespaceSpecifier" ? "*"
          : (spec.imported.name ?? spec.imported.value);
      return { kind: "import", from: file, source: bp.parent.source.value, imported };
    }
    if (binding.kind === "param") {
      const fn = binding.scope.block;
      if (!isFunctionNode(fn)) return UNKNOWN;
      const id = binding.identifier;
      for (let i = 0; i < fn.params.length; i += 1) {
        let q = fn.params[i];
        if (q.type === "AssignmentPattern") q = q.left;
        if (q.type === "RestElement") q = q.argument;
        if (q === id) return { kind: "param", fn: fnKey(fn), file, index: i, prop: null, name: id.name };
        if (q.type === "ObjectPattern") {
          for (const prop of q.properties) {
            if (prop.type !== "ObjectProperty") continue;
            let v = prop.value;
            if (v.type === "AssignmentPattern") v = v.left;
            if (v === id) return { kind: "param", fn: fnKey(fn), file, index: i, prop: keyName(prop), name: id.name };
          }
        }
      }
      return { kind: "param", fn: fnKey(fn), file, index: -1, prop: null, name: id.name };
    }
    if (bp.isFunctionDeclaration() || (binding.kind === "local" && bp.isFunction())) return { kind: "fn", key: fnKey(bp.node) };
    if (bp.isVariableDeclarator()) {
      const decl = bp.node;
      if (decl.id.type === "Identifier") return resolveInit(decl.init, bp.scope, depth + 1);
      if (decl.id.type === "ObjectPattern") {
        for (const prop of decl.id.properties) {
          if (prop.type !== "ObjectProperty") continue;
          let v = prop.value;
          if (v.type === "AssignmentPattern") v = v.left;
          if (v === binding.identifier) return { kind: "member", base: resolveInit(decl.init, bp.scope, depth + 1), prop: keyName(prop) };
        }
      }
    }
    return UNKNOWN;
  }
  function isDataDirJoin(node) {
    if (node?.type !== "CallExpression") return null;
    const name = calleeText(node.callee);
    if (name !== "path.join" && name !== "path.resolve") return null;
    const [first, ...rest] = node.arguments;
    if (first?.type !== "Identifier" || first.name !== "DATA_DIR" || !rest.length) return null;
    if (!rest.every((a) => a.type === "StringLiteral")) return null;
    return rest.map((a) => a.value).join("/");
  }
  function resolveInit(init, scope, depth) {
    if (!init || depth > 8) return UNKNOWN;
    if (isFunctionNode(init)) return { kind: "fn", key: fnKey(init) };
    if (init.type === "CallExpression" && FN_WRAPPERS.has(calleeText(init.callee)) && isFunctionNode(init.arguments[0])) {
      return { kind: "fn", key: fnKey(init.arguments[0]) };
    }
    const obj = unwrapFreeze(init);
    if (obj.type === "ObjectExpression") return { kind: "object", key: objKey(obj) };
    const store = isDataDirJoin(init);
    if (store !== null) return { kind: "store", store, constName: null, file, line: init.loc.start.line };
    if (init.type === "Identifier") return resolveIdent(init.name, scope, depth + 1);
    if (init.type === "MemberExpression" || init.type === "OptionalMemberExpression") {
      const prop = staticProp(init);
      return prop === null ? UNKNOWN : { kind: "member", base: resolveCallee(init.object, scope, depth + 1), prop };
    }
    if (init.type === "CallExpression" && init.callee.type === "MemberExpression" && staticProp(init.callee) === "fixedUnbuiltHandler"
        && init.arguments[0]?.type === "StringLiteral") {
      return { kind: "fixedUnbuilt", key: init.arguments[0].value };
    }
    if (init.type === "CallExpression") return { kind: "callResult", callee: resolveCallee(init.callee, scope, depth + 1) };
    if (init.type === "StringLiteral") return { kind: "string", value: init.value };
    if (init.type === "TemplateLiteral" && !init.expressions.length) return { kind: "string", value: init.quasis[0].value.cooked };
    return UNKNOWN;
  }
  function resolveCallee(node, scope, depth = 0) {
    if (depth > 8) return UNKNOWN;
    if (node.type === "Identifier") return resolveIdent(node.name, scope, depth);
    if (node.type === "MemberExpression" || node.type === "OptionalMemberExpression") {
      const prop = staticProp(node);
      if (prop === null) return UNKNOWN;
      return { kind: "member", base: resolveCallee(node.object, scope, depth + 1), prop };
    }
    return UNKNOWN;
  }
  function resolveArg(node, scope) {
    if (!node) return [];
    switch (node.type) {
      case "Identifier": return [resolveIdent(node.name, scope)];
      case "LogicalExpression": return [...resolveArg(node.left, scope), ...resolveArg(node.right, scope)];
      case "ConditionalExpression": return [...resolveArg(node.consequent, scope), ...resolveArg(node.alternate, scope)];
      case "MemberExpression": case "OptionalMemberExpression": return [resolveCallee(node, scope)];
      case "CallExpression": {
        // path.join(<store directory or param>, ...) names a file INSIDE that path.
        const name = calleeText(node.callee);
        if ((name === "path.join" || name === "path.resolve") && node.arguments[0]) {
          return resolveArg(node.arguments[0], scope).filter((r) => r.kind === "store" || r.kind === "param");
        }
        return [];
      }
      default: return [];
    }
  }
  function objectArg(node, scope) {
    const props = new Map();
    for (const prop of node.properties) {
      if (prop.type !== "ObjectProperty") continue;
      props.set(keyName(prop), resolveArg(prop.value, scope));
    }
    return props;
  }
  function recordObject(objNode, scope) {
    const key = objKey(objNode);
    if (objects.has(key)) return objects.get(key);
    const props = new Map();
    objects.set(key, props);
    for (const prop of objNode.properties) {
      if (prop.type === "ObjectMethod") { props.set(keyName(prop), { kind: "fn", key: fnKey(prop) }); continue; }
      if (prop.type !== "ObjectProperty") continue;
      const value = unwrapFreeze(prop.value);
      if (isFunctionNode(value)) props.set(keyName(prop), { kind: "fn", key: fnKey(value) });
      else if (value.type === "ObjectExpression") { recordObject(value, scope); props.set(keyName(prop), { kind: "object", key: objKey(value) }); }
      else if (value.type === "Identifier") props.set(keyName(prop), resolveIdent(value.name, scope));
      else if (value.type === "MemberExpression") props.set(keyName(prop), resolveCallee(value, scope));
    }
    return props;
  }

  // ── what names a function ──
  function boundObjectName(objPath) {
    let p = objPath;
    let parent = p.parentPath;
    if (parent && parent.isCallExpression() && isFreezeCall(parent.node)) { p = parent; parent = p.parentPath; }
    if (!parent) return null;
    if (parent.isVariableDeclarator() && parent.node.init === p.node && parent.node.id.type === "Identifier") return parent.node.id.name;
    if (parent.isObjectProperty() && parent.node.value === p.node) {
      const up = boundObjectName(parent.parentPath);
      return up ? `${up}.${keyName(parent.node)}` : null;
    }
    if (parent.isReturnStatement()) return "(return)";
    if (parent.isExportDefaultDeclaration()) return "default";
    if (parent.isAssignmentExpression() && parent.node.right === p.node && isStaticLhs(parent.node.left)) return srcOf(parent.node.left);
    return null;
  }
  function className(classPath) {
    const node = classPath.node;
    if (node.id) return node.id.name;
    if (classPath.parentPath?.isVariableDeclarator() && classPath.parent.id.type === "Identifier") return classPath.parent.id.name;
    return "(class)";
  }
  function localNameFor(p) {
    const node = p.node;
    const parent = p.parent;
    const pp = p.parentPath;
    if (node.type === "FunctionDeclaration") return node.id ? node.id.name : "default";
    if (node.type === "ObjectMethod") { const on = boundObjectName(pp); return on ? `${on}.${keyName(node)}` : null; }
    if (node.type === "ClassMethod" || node.type === "ClassPrivateMethod") return `${className(pp.parentPath)}.${keyName(node)}`;
    const inner = node.id ? node.id.name : null;
    const withInner = (name) => (inner && inner !== name ? `${name} [${inner}]` : name);
    if (parent.type === "VariableDeclarator" && parent.init === node && parent.id.type === "Identifier") return withInner(parent.id.name);
    if (parent.type === "CallExpression" && parent.arguments[0] === node && FN_WRAPPERS.has(calleeText(parent.callee))
        && pp.parent.type === "VariableDeclarator" && pp.parent.init === parent && pp.parent.id.type === "Identifier") return withInner(pp.parent.id.name);
    if (parent.type === "ObjectProperty" && parent.value === node) {
      const on = boundObjectName(pp.parentPath);
      if (on) return withInner(`${on}.${keyName(parent)}`);
      return inner;
    }
    if ((parent.type === "ClassProperty" || parent.type === "ClassPrivateProperty") && parent.value === node) return `${className(pp.parentPath.parentPath)}.${keyName(parent)}`;
    if (parent.type === "AssignmentExpression" && parent.right === node && isStaticLhs(parent.left)) return withInner(srcOf(parent.left));
    if (parent.type === "ExportDefaultDeclaration") return inner || "default";
    return inner;
  }
  const WRAP_UP = new Set(["VariableDeclarator", "VariableDeclaration", "ExportNamedDeclaration", "ExportDefaultDeclaration",
    "CallExpression", "ExpressionStatement", "AssignmentExpression", "ObjectProperty", "ClassProperty", "ClassPrivateProperty",
    "UnaryExpression", "AwaitExpression"]);
  function anchorLine(p) {
    const line = p.node.loc.start.line;
    let q = p;
    while (q.parentPath && WRAP_UP.has(q.parent.type) && q.parent.loc.start.line === line) q = q.parentPath;
    return q.node.loc.start.line;
  }
  function containsJsx(p) {
    let found = false;
    p.traverse({ JSXElement(q) { found = true; q.stop(); }, JSXFragment(q) { found = true; q.stop(); } });
    return found;
  }
  function paramNames(node) {
    return node.params.map((q) => {
      const r = q.type === "AssignmentPattern" ? q.left : q;
      return r.type === "Identifier" ? r.name : null;
    });
  }

  // ── registrations ──
  const appCache = new WeakMap();
  function isApp(name, scope) {
    const binding = scope.getBinding(name);
    if (!binding) return false;
    if (appCache.has(binding)) return appCache.get(binding);
    let ok = false;
    if (binding.path.isVariableDeclarator()) {
      const init = binding.path.node.init;
      if (init?.type === "CallExpression" && init.callee.type === "Identifier") {
        const cb = binding.path.scope.getBinding(init.callee.name);
        ok = Boolean(cb && cb.kind === "module" && cb.path.isImportDefaultSpecifier() && cb.path.parent.source.value === "express");
      }
    }
    appCache.set(binding, ok);
    return ok;
  }
  function conditionOf(p) {
    let q = p.parentPath;
    while (q && !q.isProgram()) {
      const at = q.node.loc.start.line;
      if (q.isIfStatement()) return `inside if (${shortSrc(q.node.test)}) at line ${at}`;
      if (q.isConditionalExpression() || q.isLogicalExpression()) return `inside a conditional expression at line ${at}`;
      if (q.isLoop()) return `inside a ${q.node.type.replace(/Statement$/, "")} loop at line ${at}`;
      if (q.isSwitchCase()) return `inside a switch case at line ${at}`;
      if (q.isTryStatement()) return `inside try at line ${at}`;
      if (q.isFunction()) return `inside a function at line ${at}`;
      q = q.parentPath;
    }
    return null;
  }
  function pathValue(node, scope) {
    if (node.type === "StringLiteral") return { value: node.value, note: null };
    if (node.type === "TemplateLiteral" && !node.expressions.length) return { value: node.quasis[0].value.cooked, note: null };
    if (node.type === "Identifier") {
      const r = resolveIdent(node.name, scope);
      if (r.kind === "string") return { value: r.value, note: `path from const ${node.name}` };
    }
    return { value: null, note: `dynamic path: ${shortSrc(node)}` };
  }
  function recordRegistration(p, method, pathNode, handlerNodes, kind) {
    const node = p.node;
    const scope = p.scope;
    const pv = pathNode ? pathValue(pathNode, scope) : { value: null, note: null };
    const shown = pv.value ?? (pathNode ? `<${shortSrc(pathNode)}>` : "*");
    const stmtLine = anchorLine(p);
    const args = handlerNodes.map((h, i) => {
      const last = i === handlerNodes.length - 1;
      if (isFunctionNode(h)) {
        const local = kind === "use" ? `[use ${shown}]` : `[${method} ${shown}]${last ? "" : ` middleware ${i + 1}`}`;
        pseudoDefs.set(h, { local, kind: kind === "use" ? "middleware" : last ? "route handler" : "route middleware", anchorLine: stmtLine });
        return { res: { kind: "fn", key: fnKey(h) }, text: "(inline)", line: h.loc.start.line };
      }
      if (h.type === "Identifier" || h.type === "MemberExpression") return { res: resolveCallee(h, scope), text: shortSrc(h), line: h.loc.start.line };
      return { res: UNKNOWN, text: shortSrc(h), line: h.loc.start.line };
    });
    const row = { file, line: node.loc.start.line, method, path: pv.value, pathShown: shown, pathNote: pv.note, args,
      condition: conditionOf(p), comment: leadingComment(stmtLine) };
    if (kind === "use") facts.uses.push(row); else facts.routes.push(row);
  }

  function readRegistryDefine(p) {
    const list = p.node.arguments[0];
    if (list?.type !== "ArrayExpression") return;
    const scope = p.scope;
    const staticValue = (node, depth = 0) => {
      if (!node || depth > 6) return { ok: false };
      switch (node.type) {
        case "StringLiteral": case "NumericLiteral": case "BooleanLiteral": return { ok: true, value: node.value };
        case "NullLiteral": return { ok: true, value: null };
        case "TemplateLiteral": return node.expressions.length ? { ok: false } : { ok: true, value: node.quasis[0].value.cooked };
        case "ArrayExpression": {
          const values = node.elements.map((e) => staticValue(e, depth + 1));
          return values.every((v) => v.ok) ? { ok: true, value: values.map((v) => v.value) } : { ok: false };
        }
        case "Identifier": {
          const b = scope.getBinding(node.name);
          if (b?.path.isVariableDeclarator() && b.kind === "const") return staticValue(b.path.node.init, depth + 1);
          return { ok: false };
        }
        case "MemberExpression": {
          const prop = staticProp(node);
          if (prop === null || node.object.type !== "Identifier") return { ok: false };
          const b = scope.getBinding(node.object.name);
          const obj = b?.path.isVariableDeclarator() ? unwrapFreeze(b.path.node.init) : null;
          if (obj?.type !== "ObjectExpression") return { ok: false };
          const hit = obj.properties.find((q) => q.type === "ObjectProperty" && keyName(q) === prop);
          return hit ? staticValue(hit.value, depth + 1) : { ok: false };
        }
        default: return { ok: false };
      }
    };
    const policyMethodOf = (callee) => {
      const direct = (node) => (node?.type === "MemberExpression" && node.object.type === "MemberExpression"
        && staticProp(node.object) === "policy" ? staticProp(node) : null);
      if (callee.type === "MemberExpression") return direct(callee);
      if (callee.type !== "Identifier") return null;
      const b = scope.getBinding(callee.name);
      const fn = b?.path.isVariableDeclarator() ? b.path.node.init : null;
      if (!isFunctionNode(fn)) return null;
      const body = fn.body.type === "BlockStatement"
        ? (fn.body.body.length === 1 && fn.body.body[0].type === "ReturnStatement" ? fn.body.body[0].argument : null)
        : fn.body;
      return body?.type === "CallExpression" ? direct(body.callee) : null;
    };
    const entries = list.elements.map((el, index) => {
      const line = el?.loc?.start.line ?? p.node.loc.start.line;
      if (el?.type !== "ArrayExpression" || el.elements.length !== 2) return { index, line, key: null, keyText: el ? shortSrc(el) : "(hole)", method: null, args: [] };
      const [keyNode, policyNode] = el.elements;
      const key = staticValue(keyNode);
      const method = policyNode?.type === "CallExpression" ? policyMethodOf(policyNode.callee) : null;
      const args = policyNode?.type === "CallExpression" ? policyNode.arguments.map((a) => {
        const v = staticValue(a);
        if (v.ok) return { ok: true, value: v.value };
        if (a.type === "Identifier") {
          const r = resolveIdent(a.name, scope);
          return { fn: a.name, fnKey: r.kind === "fn" ? r.key : null };
        }
        if (isFunctionNode(a)) return { fn: "(inline)", fnKey: fnKey(a) };
        return { ok: false, text: shortSrc(a) };
      }) : [];
      return { index, line, key: key.ok && typeof key.value === "string" ? key.value : null, keyText: shortSrc(keyNode), method, args };
    });
    registryFacts = { file, line: p.node.loc.start.line, entries };
  }

  traverse(ast, {
    Function: {
      enter(p) {
        const pseudo = pseudoDefs.get(p.node);
        const local = pseudo ? pseudo.local : localNameFor(p);
        if (!local) return;
        const key = fnKey(p.node);
        const owner = ownerOf(p);
        const ownerDef = defs.get(owner);
        const qname = ownerDef && !ownerDef.module ? `${ownerDef.qname} > ${local}` : local;
        const node = p.node;
        let kind;
        if (pseudo) kind = pseudo.kind;
        else {
          const base = node.type === "ArrowFunctionExpression" ? "arrow"
            : node.type === "FunctionDeclaration" || node.type === "FunctionExpression" ? "function"
              : node.kind === "get" ? "getter" : node.kind === "set" ? "setter" : node.kind === "constructor" ? "constructor" : "method";
          kind = `${node.async ? "async " : ""}${node.generator ? "generator " : ""}${base}`;
          const last = local.split(".").pop().replace(/ \[.*$/, "");
          if (file.startsWith("src/") && /^[A-Z]/.test(last) && containsJsx(p)) kind = "component";
        }
        const line = pseudo ? pseudo.anchorLine : anchorLine(p);
        const def = {
          key, file, line: node.loc.start.line, col: node.loc.start.column, local, qname, kind,
          top: owner === moduleKey(file), pseudo: Boolean(pseudo), params: paramNames(node),
          signature: renderParams(node.params, src), comment: leadingComment(line), exported: false,
        };
        defs.set(key, def);
        defOfNode.set(node, key);
        facts.defKeys.push(key);
      },
    },
    CallExpression(p) {
      const node = p.node;
      const callee = node.callee;
      const owner = ownerOf(p);
      // route and middleware registrations
      if (callee.type === "MemberExpression") {
        const prop = staticProp(callee);
        if (callee.object.type === "Identifier" && isApp(callee.object.name, p.scope)) {
          if (prop && ROUTE_VERBS.has(prop) && node.arguments.length >= 2) {
            recordRegistration(p, prop.toUpperCase(), node.arguments[0], node.arguments.slice(1), "route");
          } else if (prop === "use") {
            const first = node.arguments[0];
            const hasPath = first && (first.type === "StringLiteral" || first.type === "TemplateLiteral" || first.type === "Identifier" && !isFunctionNode(first)
              && resolveIdent(first.name, p.scope).kind !== "fn");
            recordRegistration(p, "USE", hasPath ? first : null, hasPath ? node.arguments.slice(1) : node.arguments, "use");
          }
        }
        // app.route("/x").get(handler) chains
        if (prop && ROUTE_VERBS.has(prop) && callee.object.type === "CallExpression") {
          let inner = callee.object;
          while (inner.type === "CallExpression" && inner.callee.type === "MemberExpression" && staticProp(inner.callee) !== "route") inner = inner.callee.object;
          if (inner.type === "CallExpression" && inner.callee.type === "MemberExpression" && staticProp(inner.callee) === "route"
              && inner.callee.object.type === "Identifier" && isApp(inner.callee.object.name, p.scope)) {
            recordRegistration(p, prop.toUpperCase(), inner.arguments[0], node.arguments, "route");
          }
        }
        // the route-authority declaration list
        if (prop === "define" && callee.object.type === "Identifier") {
          const b = p.scope.getBinding(callee.object.name);
          const init = b?.path.isVariableDeclarator() ? b.path.node.init : null;
          if (init?.type === "CallExpression" && calleeText(init.callee) === "createRouteAuthorityRegistry") readRegistryDefine(p);
        }
        // raw filesystem writes
        const receiver = calleeText(callee.object);
        if (prop && WRITE_PRIMS.has(prop) && receiver && FS_RECEIVERS.has(receiver)) {
          const targetNode = node.arguments[WRITE_PRIMS.get(prop)];
          facts.writes.push({ owner, line: node.loc.start.line, prim: `${receiver}.${prop}`,
            target: resolveArg(targetNode, p.scope), text: targetNode ? shortSrc(targetNode) : "(none)" });
        }
      }
      facts.calls.push({
        owner, line: node.loc.start.line, callee: resolveCallee(callee, p.scope),
        args: node.arguments.map((a) => (a.type === "ObjectExpression"
          ? { res: [], obj: objectArg(a, p.scope), text: shortSrc(a) }
          : { res: a.type === "SpreadElement" ? [] : resolveArg(a, p.scope), obj: null, text: shortSrc(a) })),
      });
    },
    VariableDeclarator(p) {
      const node = p.node;
      if (node.id.type !== "Identifier") return;
      const store = isDataDirJoin(node.init);
      if (store !== null) storeConsts.push({ name: node.id.name, file, line: node.loc.start.line, store });
      const obj = node.init ? unwrapFreeze(node.init) : null;
      if (obj?.type === "ObjectExpression") recordObject(obj, p.scope);
    },
    ReturnStatement(p) {
      const arg = p.node.argument ? unwrapFreeze(p.node.argument) : null;
      if (arg?.type !== "ObjectExpression") return;
      const fn = p.getFunctionParent();
      if (!fn || !defOfNode.has(fn.node)) return;
      const key = defOfNode.get(fn.node);
      const props = recordObject(arg, p.scope);
      if (!returnsOf.has(key)) returnsOf.set(key, new Map());
      for (const [k, v] of props) returnsOf.get(key).set(k, v);
    },
    ReferencedIdentifier(p) {
      const name = p.node.name;
      const res = resolveIdent(name, p.scope);
      const owner = ownerOf(p);
      if (res.kind === "store") facts.storeRefs.push({ owner, store: res.store });
      else if (res.kind === "fn" || res.kind === "import" || res.kind === "member") facts.refs.push({ owner, res });
      if (p.node.type === "Identifier" && isApp(name, p.scope)) {
        const parent = p.parent;
        if (!((parent.type === "MemberExpression" || parent.type === "OptionalMemberExpression") && parent.object === p.node)) {
          facts.appOther.push(p.node.loc.start.line);
        }
      }
    },
    "MemberExpression|OptionalMemberExpression"(p) {
      const node = p.node;
      const prop = staticProp(node);
      if (prop === null) return;
      if (node.object.type === "Identifier" && isApp(node.object.name, p.scope)) {
        const isRegistration = p.parentPath.isCallExpression() && p.parent.callee === node
          && (ROUTE_VERBS.has(prop) && p.parent.arguments.length >= 2 || prop === "use" || prop === "route");
        if (!isRegistration) facts.appMembers.set(prop, (facts.appMembers.get(prop) || 0) + 1);
        return;
      }
      if (node.object.type !== "Identifier" && node.object.type !== "MemberExpression") return;
      const base = resolveCallee(node.object, p.scope);
      if (["param", "object", "callResult", "import", "member"].includes(base.kind)) facts.members.push({ owner: ownerOf(p), res: { kind: "member", base, prop } });
    },
    ExportNamedDeclaration(p) {
      const node = p.node;
      const map = exportsOf.get(file);
      if (node.declaration) {
        const d = node.declaration;
        if (d.type === "FunctionDeclaration" && d.id) { map.set(d.id.name, { kind: "fn", key: fnKey(d) }); facts.exportedLocal.add(d.id.name); }
        if (d.type === "ClassDeclaration" && d.id) facts.exportedLocal.add(d.id.name);
        if (d.type === "VariableDeclaration") {
          for (const decl of d.declarations) {
            if (decl.id.type !== "Identifier") continue;
            map.set(decl.id.name, resolveInit(decl.init, p.scope, 0));
            facts.exportedLocal.add(decl.id.name);
          }
        }
      }
      for (const spec of node.specifiers || []) {
        const exported = spec.exported.name ?? spec.exported.value;
        if (node.source) map.set(exported, { kind: "import", from: file, source: node.source.value, imported: spec.local?.name ?? "default" });
        else { map.set(exported, resolveIdent(spec.local.name, p.scope)); facts.exportedLocal.add(spec.local.name); }
      }
    },
    ExportDefaultDeclaration(p) {
      const d = p.node.declaration;
      const map = exportsOf.get(file);
      if (isFunctionNode(d)) map.set("default", { kind: "fn", key: fnKey(d) });
      else if (d.type === "Identifier") { map.set("default", resolveIdent(d.name, p.scope)); facts.exportedLocal.add(d.name); }
      if (d.id) facts.exportedLocal.add(d.id.name);
    },
  });

  for (const key of facts.defKeys) {
    const def = defs.get(key);
    const plain = def.local.replace(/ \[.*$/, "");
    def.exported = def.top && !def.pseudo && (facts.exportedLocal.has(plain) || def.local === "default");
  }
}

// ── cross-module resolution ───────────────────────────────────────────────────────────────────────
const fileSet = new Set();
function resolveImport(res) {
  if (!res.source.startsWith(".")) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(res.from), res.source));
  for (const candidate of [base, `${base}.mjs`, `${base}.js`, `${base}.jsx`, `${base}/index.js`]) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}
const contextBindings = new Map();   // "<file>::<param name>" -> [resolution]

function propMaps(res, depth = 0) {
  if (!res || depth > 12) return [];
  switch (res.kind) {
    case "object": return objects.has(res.key) ? [objects.get(res.key)] : [];
    case "callResult": return finalFns(res.callee, depth + 1).map((k) => returnsOf.get(k)).filter(Boolean);
    case "import": {
      const target = resolveImport(res);
      if (!target) return [];
      if (res.imported === "*") return [exportsOf.get(target)];
      const next = exportsOf.get(target)?.get(res.imported);
      return next ? propMaps(next, depth + 1) : [];
    }
    case "param": return (contextBindings.get(`${res.file}::${res.name}`) || []).flatMap((r) => propMaps(r, depth + 1));
    case "member": return propMaps({ kind: "member-value", base: res.base, prop: res.prop }, depth + 1);
    case "member-value": return propMaps(res.base, depth + 1).map((m) => m.get(res.prop)).filter(Boolean).flatMap((r) => propMaps(r, depth + 1));
    default: return [];
  }
}
function finalFns(res, depth = 0) {
  if (!res || depth > 12) return [];
  switch (res.kind) {
    case "fn": return defs.has(res.key) ? [res.key] : [];
    case "import": {
      const target = resolveImport(res);
      const next = target ? exportsOf.get(target)?.get(res.imported) : null;
      return next ? finalFns(next, depth + 1) : [];
    }
    case "member": {
      const out = [];
      for (const map of propMaps(res.base, depth + 1)) {
        const value = map.get(res.prop);
        if (value) out.push(...finalFns(value, depth + 1));
      }
      return [...new Set(out)];
    }
    default: return [];
  }
}

// ── build ──────────────────────────────────────────────────────────────────────────────────────────
async function build() {
  const { files, skipped } = listSourceFiles();
  for (const f of files) fileSet.add(f);
  for (const f of files) collectFile(f, fs.readFileSync(path.join(ROOT, f), "utf8"));

  const storeByConst = new Map();   // "<file>::<name>" -> store const
  for (const s of storeConsts) storeByConst.set(`${s.file}::${s.name}`, s);
  const allCalls = [...fileFacts.values()].flatMap((f) => f.calls);

  // Context objects handed to handler factories: createX(CONTEXT) binds the factory's parameter name, in the
  // factory's module, to CONTEXT. Two passes, because a callee can itself be reached through a context.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const call of allCalls) {
      for (const target of finalFns(call.callee)) {
        const def = defs.get(target);
        call.args.forEach((arg, i) => {
          const name = def.params[i];
          if (!name) return;
          for (const r of arg.res) {
            if (!["object", "callResult", "import"].includes(r.kind)) continue;
            if (!propMaps(r).length) continue;
            const k = `${def.file}::${name}`;
            const list = contextBindings.get(k) || [];
            if (!list.includes(r)) list.push(r);
            contextBindings.set(k, list);
          }
        });
      }
    }
  }

  // Edges: every reference to a function (called or passed), per owning function.
  const edges = new Map();
  const addEdge = (from, to) => { if (!edges.has(from)) edges.set(from, new Set()); edges.get(from).add(to); };
  for (const facts of fileFacts.values()) {
    for (const ref of [...facts.refs, ...facts.members]) for (const to of finalFns(ref.res)) addEdge(ref.owner, to);
  }

  // Store paths: a resolution is a store when it names a DATA_DIR const.
  const storeOf = (r) => (r.kind === "store" ? r.store : null);

  // Parametric writers: which of a function's parameters (index, destructured property) reach a write target.
  const paramWrites = new Map();   // fnKey -> Set("i|prop")
  const addParamWrite = (r) => {
    if (r.kind !== "param" || r.index < 0 || !defs.has(r.fn)) return false;
    const tag = `${r.index}|${r.prop ?? ""}`;
    if (!paramWrites.has(r.fn)) paramWrites.set(r.fn, new Set());
    if (paramWrites.get(r.fn).has(tag)) return false;
    paramWrites.get(r.fn).add(tag);
    return true;
  };
  const allWrites = [...fileFacts.values()].flatMap((f) => f.writes);
  for (const w of allWrites) for (const r of w.target) addParamWrite(r);
  const argValues = (call, tag) => {
    const [i, prop] = tag.split("|");
    const arg = call.args[Number(i)];
    if (!arg) return null;
    if (!prop) return arg.obj ? null : arg.res;
    return arg.obj ? (arg.obj.get(prop) ?? null) : null;
  };
  const calleeFns = new Map(allCalls.map((c) => [c, finalFns(c.callee)]));
  for (let changed = true; changed;) {
    changed = false;
    for (const call of allCalls) {
      for (const target of calleeFns.get(call)) {
        for (const tag of paramWrites.get(target) || []) {
          for (const r of argValues(call, tag) || []) if (addParamWrite(r)) changed = true;
        }
      }
    }
  }

  // Direct writers: a function whose own body names the store it writes.
  const direct = new Map();        // owner -> Map(store -> "direct" | "by reference")
  const addDirect = (owner, store, how) => {
    if (!direct.has(owner)) direct.set(owner, new Map());
    const m = direct.get(owner);
    if (!m.has(store) || m.get(store) === "by reference") m.set(store, how);
  };
  const unresolvedWrites = [];     // { owner, line, file, what, text }
  const ownersWithUnresolvedRaw = new Set();
  for (const facts of fileFacts.values()) {
    for (const w of facts.writes) {
      const stores = w.target.map(storeOf).filter(Boolean);
      stores.forEach((s) => addDirect(w.owner, s, "direct"));
      const viaParam = w.target.some((r) => r.kind === "param" && r.index >= 0 && defs.has(r.fn));
      if (!stores.length && !viaParam) {
        ownersWithUnresolvedRaw.add(w.owner);
        unresolvedWrites.push({ owner: w.owner, file: facts.file, line: w.line, what: w.prim, text: w.text, raw: true });
      }
    }
    for (const call of facts.calls) {
      for (const target of calleeFns.get(call)) {
        for (const tag of paramWrites.get(target) || []) {
          const values = argValues(call, tag) || [];
          const stores = values.map(storeOf).filter(Boolean);
          stores.forEach((s) => addDirect(call.owner, s, "direct"));
          const viaParam = values.some((r) => r.kind === "param" && r.index >= 0 && defs.has(r.fn));
          if (!stores.length && !viaParam) {
            const [i, prop] = tag.split("|");
            const arg = call.args[Number(i)];
            unresolvedWrites.push({ owner: call.owner, file: facts.file, line: call.line, what: `${defs.get(target).qname}(…)`,
              text: `${prop ? `${prop}: ` : ""}${arg ? arg.text : "(argument missing)"}` });
          }
        }
      }
    }
  }
  // By reference: a raw write whose target could not be resolved, in a function that names store constants.
  for (const facts of fileFacts.values()) {
    for (const ref of facts.storeRefs) if (ownersWithUnresolvedRaw.has(ref.owner)) addDirect(ref.owner, ref.store, "by reference");
  }
  // A by-reference attribution explains an unresolved raw write; it is then no longer "unresolved".
  const explained = new Set([...direct].filter(([, m]) => [...m.values()].includes("by reference")).map(([o]) => o));

  const reach = (starts) => {
    const seen = new Set();
    const stack = [...starts];
    while (stack.length) {
      const k = stack.pop();
      if (seen.has(k)) continue;
      seen.add(k);
      for (const next of edges.get(k) || []) stack.push(next);
    }
    return seen;
  };
  const storesReached = (starts) => {
    const out = new Set();
    for (const k of reach(starts)) for (const s of (direct.get(k) || new Map()).keys()) out.add(s);
    return [...out].sort(cmp);
  };

  // Routes and middleware.
  const routes = [...fileFacts.values()].flatMap((f) => f.routes);
  const uses = [...fileFacts.values()].flatMap((f) => f.uses);
  for (const r of [...routes, ...uses]) {
    r.argFns = r.args.map((a) => finalFns(a.res));
    r.stores = storesReached(r.argFns.flat());
    r.key = r.path === null ? null : `${r.method} ${r.path}`;
  }

  const registry = await evaluateRegistry(routes);

  return { files, skipped, routes, uses, registry, direct, explained, unresolvedWrites, storesReached, edges, paramWrites };
}

// ── registry: the real policy factory, define() and measurement ────────────────────────────────────
async function evaluateRegistry(routes) {
  const policyModule = await import(pathToFileURL(path.join(ROOT, "server", "route-authority-policy.mjs")).href);
  const registrationModule = await import(pathToFileURL(path.join(ROOT, "server", "route-authority-registration.mjs")).href);
  const out = { found: Boolean(registryFacts), file: registryFacts?.file, line: registryFacts?.line, table: {}, deciders: new Map(),
    unreadable: [], rejected: [], measured: null, declaredCount: 0 };
  if (!registryFacts) return out;
  const registry = policyModule.createRouteAuthorityRegistry({ rolesProvider: () => [] });
  const stub = (name) => ({ [name]: function codeMapStub() { throw new Error("code-map stub: never called"); } })[name];
  const entries = [];
  for (const e of registryFacts.entries) {
    if (e.key === null || !e.method) { out.unreadable.push({ ...e, reason: e.key === null ? "key not a static string" : "policy call not recognised" }); continue; }
    // The decider positions: capability(capabilities, error, ownership) and ownership(decide).
    const deciderAt = e.method === "capability" ? 2 : e.method === "ownership" ? 0 : -1;
    const args = [];
    let readable = true;
    e.args.forEach((a, i) => {
      if (i === deciderAt) { if (a.fn) args.push(stub(a.fn)); else if (a.ok && a.value === null) args.push(null); else readable = false; return; }
      if (a.ok) args.push(a.value);
      else if (e.method === "capability" && i === 1) args.push("(message not statically readable)");
      else readable = false;
    });
    if (e.method === "capability" && !(e.args[0]?.ok)) readable = false;
    if (!readable) { out.unreadable.push({ ...e, reason: "an argument is not statically readable" }); continue; }
    let policy;
    try { policy = registry.policy[e.method](...args); } catch (error) { out.rejected.push({ ...e, reason: error.message }); continue; }
    entries.push([e.key, policy]);
    const decider = deciderAt >= 0 ? e.args[deciderAt] : null;
    out.deciders.set(e.key, decider?.fn ? [{ name: decider.fn, fnKey: decider.fnKey }] : []);
  }
  out.table = registry.define(entries);
  out.declaredCount = registryFacts.entries.length;

  const routeLayers = new Map();
  const counts = new Map();
  for (const r of routes) {
    if (!MUTATING.has(r.method) || r.key === null) continue;
    counts.set(r.key, (counts.get(r.key) || 0) + 1);
    if (!routeLayers.has(r.key)) routeLayers.set(r.key, []);
    for (const a of r.args) {
      routeLayers.get(r.key).push({ handle: a.res.kind === "fixedUnbuilt"
        ? registry.fixedUnbuiltHandler(a.res.key, { status: 501, body: null })
        : stub("codeMapStubLayer") });
    }
  }
  const duplicateRoutes = [...counts].filter(([, n]) => n > 1).map(([key, count]) => ({ key, count }));
  out.measured = registrationModule.installAndMeasureRouteAuthority({ registry, routeLayers, duplicateRoutes });
  return out;
}

// ── render ─────────────────────────────────────────────────────────────────────────────────────────
const md = (s) => String(s).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/\r?\n/g, " ");
const code = (s) => `\`${String(s).replace(/`/g, "'").replace(/\|/g, "\\|")}\``;
const where = (file, line) => `${file}:${line}`;

function permissionOf(route, registry) {
  const declared = route.key !== null ? registry.table[route.key] : undefined;
  if (declared) {
    const caps = [...declared.capabilities];
    const deciders = (registry.deciders.get(route.key) || []).map((d) => d.name);
    const withDeciders = deciders.length ? ` + ownership (${deciders.join(", ")})` : "";
    if (declared.authorityClass === "capability") {
      return { known: true, text: `capability: ${caps.length > 1 ? `any of ${caps.join(", ")}` : caps.join("")}${withDeciders}` };
    }
    if (declared.authorityClass === "ownership") return { known: true, text: `ownership (${deciders.join(", ") || "decider not named"})` };
    return { known: true, text: declared.authorityClass };
  }
  if (!MUTATING.has(route.method)) return { known: false, text: "unknown (registry declares writes only)" };
  if (route.key !== null && registry.unreadable.some((e) => e.key === route.key)) return { known: false, text: "unknown (declaration not statically readable)" };
  if (route.key !== null && registry.rejected.some((e) => e.key === route.key)) return { known: false, text: "unknown (declaration rejected by the registry)" };
  return { known: false, text: "unknown (no declaration in the registry)" };
}

function handlerCell(route) {
  const parts = route.args.map((a, i) => {
    const fns = route.argFns[i];
    const loc = fns.length ? fns.map((k) => { const d = defs.get(k); return where(d.file, d.line); }).join(", ") : null;
    if (a.text === "(inline)") return loc;
    if (a.res.kind === "fixedUnbuilt") return `${code(a.text)} (registry fixed response)`;
    return loc ? `${code(a.text)} ${loc}` : `${code(a.text)} (not resolved)`;
  });
  const handler = parts.pop();
  return parts.length ? `${handler} (after ${parts.join("; ")})` : handler;
}

function render(model) {
  const { files, skipped, routes, uses, registry, direct, explained, unresolvedWrites } = model;
  const L = [];
  const fnDefs = [...defs.values()].filter((d) => !d.module).sort(byKeys("file", "line", "col", "qname"));
  const named = fnDefs.filter((d) => !d.pseudo).length;
  const sortedRoutes = routes.slice().sort(byKeys((r) => r.pathShown, "method", "file", "line"));
  const sortedUses = uses.slice().sort(byKeys("file", "line"));
  const perms = new Map(sortedRoutes.map((r) => [r, permissionOf(r, registry)]));
  const unknownRoutes = sortedRoutes.filter((r) => !perms.get(r).known);
  const unknownWrites = unknownRoutes.filter((r) => MUTATING.has(r.method));
  const byMethod = new Map();
  for (const r of sortedRoutes) byMethod.set(r.method, (byMethod.get(r.method) || 0) + 1);
  const methodTally = [...byMethod].sort(byKeys((x) => x[0])).map(([m, n]) => `${m} ${n}`).join(", ");
  const conditional = sortedRoutes.filter((r) => r.condition);

  // stores: one row per DATA_DIR path constant; writers and routes per store file
  const stores = storeConsts.slice().sort(byKeys("store", "file", "line", "name"));
  const writersOf = new Map();
  for (const [owner, m] of direct) for (const [store, how] of m) {
    if (!writersOf.has(store)) writersOf.set(store, []);
    writersOf.get(store).push({ owner, how });
  }
  const routesOf = (store, list) => list.filter((r) => r.stores.includes(store));
  const dirs = stores.filter((s) => !/\.json$/.test(s.store));

  const measured = registry.measured;
  const dirsCount = dirs.length;
  const perDir = (prefix) => files.filter((f) => f.startsWith(prefix)).length;
  const appOther = [...fileFacts.values()].flatMap((f) => f.appOther.map((line) => where(f.file, line))).sort(cmp);
  const appMembers = new Map();
  for (const f of fileFacts.values()) for (const [k, n] of f.appMembers) appMembers.set(k, (appMembers.get(k) || 0) + n);
  const trulyUnresolved = unresolvedWrites.filter((w) => !(w.raw && explained.has(w.owner)))
    .sort(byKeys("file", "line", "what", "text"));

  L.push("# Code map");
  L.push("");
  L.push("Generated by `npm run map` (tools/code-map.mjs) from the source tree alone. **Do not edit by hand**: re-run it after");
  L.push("changing a route, a permission declaration or a data store. Re-running it on an unchanged tree reproduces this");
  L.push("file byte for byte (`node docs/code-map-check.mjs` asserts that, and that the tables are complete).");
  L.push("");
  L.push("Contents: [Summary](#summary) · [Method and limits](#method-and-limits) · [Routes](#routes) ·");
  L.push("[Middleware](#middleware-appuse) · [Data stores](#data-stores) · [Functions](#functions)");
  L.push("");
  L.push("## Summary");
  L.push("");
  L.push(`- Files scanned: ${files.length} (server ${perDir("server/")}, shared ${perDir("shared/")}, src ${perDir("src/")}); parse failures: ${parseFailures.length}.`);
  for (const f of parseFailures.slice().sort(byKeys("file"))) L.push(`  - PARSE FAILURE ${code(f.file)}: ${md(f.message)}`);
  if (skipped.length) L.push(`- Not scanned (outside the globs server/*.mjs, server/index.js, shared/*.mjs, src/**/*.js(x)): ${skipped.map(code).join(", ")}.`);
  L.push(`- Functions: ${fnDefs.length} (${named} named; ${fnDefs.length - named} inline route or middleware handlers).`);
  L.push(`- Routes: ${sortedRoutes.length} registrations (${methodTally}); ${conditional.length} registered conditionally.`);
  L.push(`- Permissions: read from the registry for ${sortedRoutes.length - unknownRoutes.length} routes; **unknown for ${unknownRoutes.length}** `
    + `(${unknownRoutes.length - unknownWrites.length} reads, which the registry does not declare; ${unknownWrites.length} writes).`);
  L.push(`- Registry: ${registry.declaredCount} declarations read from ${registry.found ? code(`routeAuthorityRegistry.define([...])`) + ` at ${where(registry.file, registry.line)}` : "(NOT FOUND)"}; `
    + `${Object.keys(registry.table).length} accepted by the real define(); ${registry.unreadable.length} not statically readable; ${registry.rejected.length} rejected.`);
  if (measured) {
    const c = measured.completeness;
    L.push(`- Registry measurement (the real installAndMeasureRouteAuthority over stub layers built from this parse): `
      + `available=${measured.available}, code=${measured.code}; route without declaration ${c.routeWithoutDeclaration.length}, `
      + `declaration without route ${c.declarationWithoutRoute.length}, disagreements ${measured.disagreements.length}, `
      + `duplicate routes ${measured.duplicateRoutes.length}, duplicate declarations ${measured.duplicateDeclarations.length}, `
      + `invalid declarations ${measured.invalidDeclarations.length}.`);
    for (const k of [...c.routeWithoutDeclaration].sort(cmp)) L.push(`  - route without declaration: ${code(k)}`);
    for (const k of [...c.declarationWithoutRoute].sort(cmp)) L.push(`  - declaration without route: ${code(k)}`);
    for (const d of [...measured.disagreements].sort(byKeys("route"))) L.push(`  - disagreement: ${code(d.route)} (${md(d.reason)})`);
    for (const d of [...measured.invalidDeclarations].sort(byKeys((x) => String(x.key)))) L.push(`  - invalid declaration: ${code(String(d.key))} (${md(d.reason)})`);
  }
  for (const e of registry.unreadable) L.push(`  - declaration not readable at ${where(registry.file, e.line)}: ${code(e.keyText)} (${md(e.reason)})`);
  for (const e of registry.rejected) L.push(`  - declaration rejected at ${where(registry.file, e.line)}: ${code(e.keyText)} (${md(e.reason)})`);
  L.push(`- Data stores: ${stores.length} paths joined onto DATA_DIR (${stores.length - dirsCount} JSON files, ${dirsCount} directories).`);
  L.push(`- Write sites whose target the method could not name: ${trulyUnresolved.length} (listed under [Data stores](#data-stores)).`);
  L.push("");

  L.push("## Method and limits");
  L.push("");
  L.push("- **Parser.** @babel/parser (plugin `jsx`) and @babel/traverse's lexical scopes; no source is executed. `server/index.js` is");
  L.push("  never imported (importing it boots the server).");
  L.push("- **Functions** are the NAMED ones: function declarations; functions and arrows bound to a variable (also through");
  L.push("  `memo`, `forwardRef`, `useCallback`); functions that are properties of an object literal bound to a name or returned");
  L.push("  by a function; class methods; assignments to a name; named function expressions. Anonymous callbacks are not listed:");
  L.push("  their bodies count as part of the enclosing function. Inline route and middleware handlers are listed under the");
  L.push("  route's name, e.g. `[POST /x]`. Nested functions are named `outer > inner`.");
  L.push("- **Descriptions** are the first sentence of the comment block directly above the function's line (no blank line");
  L.push("  between). A block that documents a whole section, or a declaration sharing that line, shows that block's first");
  L.push("  sentence. Where there is no comment the description is the function's name split into words, marked `(from name)`;");
  L.push("  nothing is inferred from the body. Kind `component` means a capitalised function under src/ whose body contains JSX.");
  L.push("- **Routes** are the `app.<verb>(path, ...handlers)` and `app.route(path).<verb>(...)` calls on the Express app.");
  L.push("  A registration made any other way is not seen; as a tripwire, every other use of `app` is listed here:");
  L.push(`  members used ${[...appMembers].sort(byKeys((x) => x[0])).map(([k, n]) => `${code(k)}×${n}`).join(", ") || "none"}; `
    + `app passed as a value at ${appOther.length ? appOther.map(code).join(", ") : "no site"}.`);
  L.push("- **Permission** is taken from the route registry only: the entries of `routeAuthorityRegistry.define([...])` are");
  L.push("  rebuilt through the real `createRouteAuthorityRegistry().policy` factory (server/route-authority-policy.mjs) and");
  L.push("  passed to its real `define()`; the class and capabilities shown are what `define()` returns. The ownership decider");
  L.push("  names are read from the declaration's arguments. The registry declares POST, PUT, PATCH and DELETE routes only, so");
  L.push("  every read (GET) is `unknown` here: reads are gated by middleware (see [Middleware](#middleware-appuse)) and inside");
  L.push("  handlers, which this map does not interpret.");
  L.push("- **Stores written** are derived statically. A *store* is a constant initialised to `path.join(DATA_DIR, \"<name>\")`.");
  L.push("  A function *writes* a store when its own body (anonymous callbacks included) passes that constant, directly or");
  L.push("  through a parameter of a called function, to `writeStoreFile`, `localMutationWithAudit({ storePath })` or a raw");
  L.push("  `fs` write (writeFileSync, renameSync target, appendFileSync, copyFileSync target, unlinkSync, rmSync and the");
  L.push("  async forms, on a receiver named fs, fsApi, fsp or fs.promises). A parameter that reaches such a target makes the");
  L.push("  function a writer of whatever store constant its callers pass there (fixed point over all call sites). A raw write");
  L.push("  whose target cannot be named, in a function that names store constants, is attributed to those constants and");
  L.push("  marked *by reference*. A route writes the stores of every function reachable from its handlers, where");
  L.push("  \"reachable\" follows every reference to a function (called or passed as a value), imports, and members of");
  L.push("  context objects handed to handler factories (`createX(CONTEXT)` binds the factory's parameter name to CONTEXT for");
  L.push("  the whole module, e.g. `ctx.commit`).");
  L.push("- **Limits of that method.** Over-approximation: a function passed as a value counts as called, and every branch");
  L.push("  counts (a write only on a failure path is still listed). Under-approximation: calls through data (a function stored");
  L.push("  in an array or map and called by lookup), `this.x()`, dynamic property names, re-assigned variables, and a target");
  L.push("  built by an expression the resolver does not follow (e.g. `path.join(path.dirname(accountsPath), \"x.json\")`) are");
  L.push("  not followed; such targets are listed as unresolved write sites. Writes made by middleware (`app.use`) are shown");
  L.push("  on the middleware, not on the routes behind it. Writers reached only by timers or at start-up have no route.");
  L.push("  Only DATA_DIR files count: Odoo writes (`executeOdoo`) and the session store are not shown. `none` therefore means");
  L.push("  \"reaches no DATA_DIR writer\", not \"changes nothing\". To see the chain behind any cell, run");
  L.push("  `node tools/code-map.mjs --explain \"<METHOD> <path>\"`.");
  L.push("");

  // ── routes ──
  L.push(`## Routes`);
  L.push("");
  L.push(`${sortedRoutes.length} registrations, sorted by path then method. \`Permission\` is from the registry; \`Stores written\` is derived`);
  L.push("(see [Method and limits](#method-and-limits)).");
  L.push("");
  L.push("| Method | Path | Handler | Permission (registry) | Stores written | Registered |");
  L.push("|---|---|---|---|---|---|");
  for (const r of sortedRoutes) {
    const notes = [r.pathNote, r.condition].filter(Boolean).map(md).join("; ");
    L.push(`| ${r.method} | ${code(r.pathShown)} | ${handlerCell(r)} | ${md(perms.get(r).text)} | ${r.stores.map(code).join(", ") || "none"} | ${where(r.file, r.line)}${notes ? ` (${notes})` : ""} |`);
  }
  L.push("");

  // ── middleware ──
  L.push("## Middleware (app.use)");
  L.push("");
  L.push("In source order, which is the order Express registers them (a registration inside a loop runs once per item).");
  L.push("");
  L.push("| Registered | Path prefix | Handler | Stores written | Notes |");
  L.push("|---|---|---|---|---|");
  for (const u of sortedUses) {
    const notes = [u.pathNote, u.condition, u.comment].filter(Boolean).map(md).join("; ");
    L.push(`| ${where(u.file, u.line)} | ${code(u.pathShown)} | ${handlerCell(u)} | ${u.stores.map(code).join(", ") || "none"} | ${notes} |`);
  }
  L.push("");

  // ── stores ──
  L.push("## Data stores");
  L.push("");
  L.push("| Store | Constant | Declared | Writer functions | Writing routes |");
  L.push("|---|---|---|---|---|");
  const storeNames = [...new Set(stores.map((s) => s.store))].sort(cmp);
  for (const name of storeNames) {
    const consts = stores.filter((s) => s.store === name);
    L.push(`| ${code(name)} | ${consts.map((s) => code(s.name)).join(", ")} | ${consts.map((s) => where(s.file, s.line)).join(", ")} | `
      + `${(writersOf.get(name) || []).length} | ${routesOf(name, sortedRoutes).length} |`);
  }
  L.push("");
  for (const name of storeNames) {
    const consts = stores.filter((s) => s.store === name);
    const writers = (writersOf.get(name) || []).map((w) => {
      const d = defs.get(w.owner);
      return { text: `${code(d.module ? `<module ${d.file}>` : d.qname)} ${d.module ? d.file : where(d.file, d.line)}${w.how === "by reference" ? " (by reference)" : ""}`, sort: `${d.file}\u0000${String(d.line || 0).padStart(6, "0")}\u0000${d.qname}` };
    }).sort(byKeys("sort"));
    const rs = routesOf(name, sortedRoutes);
    const ms = routesOf(name, sortedUses);
    L.push(`#### ${code(name)}`);
    L.push("");
    L.push(`- Constant: ${consts.map((s) => `${code(s.name)} (${where(s.file, s.line)})`).join(", ")}`);
    L.push(`- Writer functions (${writers.length}): ${writers.map((w) => w.text).join("; ") || "none"}`);
    L.push(`- Writing routes (${rs.length}): ${rs.map((r) => code(`${r.method} ${r.pathShown}`)).join(", ") || "none"}`);
    if (ms.length) L.push(`- Middleware reaching a writer (${ms.length}): ${ms.map((u) => `${code(u.pathShown)} ${where(u.file, u.line)}`).join(", ")}`);
    L.push("");
  }
  L.push("### Unresolved write sites");
  L.push("");
  L.push(`${trulyUnresolved.length} write sites whose target is not a store constant, not a parameter the method follows, and not in a`);
  L.push("function that names a store constant. Most are temporary files; each is listed so a store written here is not silently missed.");
  L.push("");
  L.push("| Where | In function | Write | Target expression |");
  L.push("|---|---|---|---|");
  for (const w of trulyUnresolved) {
    const d = defs.get(w.owner);
    L.push(`| ${where(w.file, w.line)} | ${code(d.module ? "<module>" : d.qname)} | ${code(w.what)} | ${code(w.text)} |`);
  }
  L.push("");

  // ── functions ──
  L.push(`## Functions`);
  L.push("");
  L.push(`${fnDefs.length} functions in ${files.length} files. Sorted by file, then line.`);
  L.push("");
  for (const file of files) {
    const list = fnDefs.filter((d) => d.file === file);
    L.push(`### ${code(file)} (${list.length})`);
    L.push("");
    if (!list.length) { L.push(parseFailures.some((f) => f.file === file) ? "Not parsed (see Summary)." : "No named functions."); L.push(""); continue; }
    L.push("| Where | Function | Kind | Description |");
    L.push("|---|---|---|---|");
    for (const d of list) {
      const desc = d.comment ? md(d.comment) : d.pseudo ? "(inline handler; no comment above the registration)" : `(from name) ${md(nameWords(d.local))}`;
      L.push(`| ${where(d.file, d.line)} | ${code(`${d.qname}${d.pseudo ? "" : d.signature}`)} | ${d.exported ? "export " : ""}${d.kind} | ${desc} |`);
    }
    L.push("");
  }
  return L;
}

// --explain: the reference chain from a route's handlers to each writer, one store at a time.
function explain(model, wanted) {
  const [method, ...rest] = wanted.trim().split(/\s+/);
  const matches = model.routes.filter((r) => r.method === method.toUpperCase() && r.pathShown === rest.join(" "));
  if (!matches.length) { console.log(`code-map: no route ${wanted}`); return 1; }
  const label = (k) => { const d = defs.get(k); return d.module ? `<module ${d.file}>` : `${d.qname} (${where(d.file, d.line)})`; };
  for (const r of matches) {
    console.log(`${r.method} ${r.pathShown} registered at ${where(r.file, r.line)}; stores: ${r.stores.join(", ") || "none"}`);
    const parent = new Map();
    const queue = [];
    for (const k of r.argFns.flat()) if (!parent.has(k)) { parent.set(k, null); queue.push(k); }
    for (let i = 0; i < queue.length; i += 1) {
      for (const next of [...(model.edges.get(queue[i]) || [])].sort(cmp)) if (!parent.has(next)) { parent.set(next, queue[i]); queue.push(next); }
    }
    for (const store of r.stores) {
      const writer = queue.find((k) => model.direct.get(k)?.has(store));
      const chain = [];
      for (let k = writer; k !== null && k !== undefined; k = parent.get(k)) chain.unshift(label(k));
      console.log(`  ${store} (${model.direct.get(writer).get(store)}):\n    ${chain.join("\n    -> ")}`);
    }
  }
  return 0;
}

const model = await build();
if (opts.explain) process.exit(explain(model, opts.explain));
const lines = render(model);
const eol = /\r\n/.test(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) ? "\r\n" : "\n";
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join(eol) + eol);
const fnCount = [...defs.values()].filter((d) => !d.module).length;
const shownOut = path.relative(process.cwd(), OUT);
console.log(`code-map: wrote ${shownOut && !shownOut.startsWith("..") ? shownOut : OUT}: ${model.files.length} files, ${fnCount} functions, ${model.routes.length} routes, `
  + `${storeConsts.length} store paths, ${parseFailures.length} parse failures.`);
