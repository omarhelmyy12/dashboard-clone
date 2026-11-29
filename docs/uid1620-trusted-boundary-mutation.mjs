import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POLICY = path.join(APP, "server", "route-authority-policy.mjs");
const CAPABILITIES = path.join(APP, "server", "account-capabilities.mjs");
const REGISTRATION = path.join(APP, "server", "route-authority-registration.mjs");
const PROBE = path.join(APP, "docs", "uid1620-trusted-boundary-probe.mjs");
const allowDirty = process.argv.includes("--allow-dirty");
const initialStatus = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" }).stdout;
if (initialStatus.trim() && !allowDirty) {
  console.error("UID 1620 trusted-boundary mutations require a clean worktree.");
  process.exit(2);
}
const originals = new Map([POLICY, CAPABILITIES, REGISTRATION, PROBE]
  .map((file) => [file, crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")]));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1620-trusted-mutations-"));
const effects = path.join(root, "effects");
fs.mkdirSync(effects);
let odooCalls = 0;
let pass = 0;
let fail = 0;
const children = new Set();
const trap = http.createServer((req, res) => {
  odooCalls += 1; req.resume(); res.writeHead(500); res.end();
});
const replaceOnce = (source, anchor, replacement, label) => {
  assert.equal(source.split(anchor).length - 1, 1, `${label}: mutation anchor must occur once`);
  return source.replace(anchor, replacement);
};
const sequence = (...steps) => (source) => steps.reduce((value, step) => step(value), source);
const addFsImport = (source) => `import fs from "node:fs";\n${source}`;
const fixedBodyAnchor = "    const handler = function fixedUnbuiltRoute(_req, res) {\n      res.status(response.status).json(frozenBody);\n    };";

const mutants = [
  ["wrong-capability", { policy: (s) => replaceOnce(s,
    "policy.capabilities.some((capability) => accountHoldsCapability(req.account, capability))",
    'accountHoldsCapability(req.account, "manageRoles")', "wrong-capability") }],
  ["capability-effect-before-authorization", { policy: (s) => replaceOnce(s,
    "      try {\n        if (policy.authorityClass === \"capability\") {",
    "      try {\n        if (policy.authorityClass === \"capability\") await effectfulHandler(req, res, next);\n        if (policy.authorityClass === \"capability\") {", "capability-order") }],
  ["ownership-effect-before-awaited-decision", { policy: (s) => replaceOnce(s,
    '} else if (policy.authorityClass === "ownership" && !(await decideOwnership(policy.decide, req, res))) {',
    '} else if (policy.authorityClass === "ownership" && (await effectfulHandler(req, res, next), !(await decideOwnership(policy.decide, req, res)))) {',
    "ownership-order") }],
  ["filesystem-effect-before-capability-denial", { policy: sequence(addFsImport, (s) => replaceOnce(s,
    '        if (policy.authorityClass === "capability") {',
    '        if (policy.authorityClass === "capability") {\n          fs.writeFileSync(process.env.UID1620_EFFECT_FILE, "effect");', "pre-denial-fs")) }],
  ["capability-resolver-selectively-allows-employees", { capabilities: (s) => replaceOnce(s,
    "export function accountCanFromRoles(account, action, roles) {\n  return accountHasCapability(account, action, roles);",
    'export function accountCanFromRoles(account, action, roles) {\n  if (account?.roleKey === "employee") return true;\n  return accountHasCapability(account, action, roles);', "employee-bypass") }],
  ["copied-policy-metadata", { policy: (s) => replaceOnce(s,
    "    if (actual !== expected) return Object.freeze({ authentic: false, reason: \"wrapper-policy-mismatch\" });",
    '    if (actual !== expected && handlers[0]?.handle?.authorityClass !== expected.authorityClass) return Object.freeze({ authentic: false, reason: "wrapper-policy-mismatch" });',
    "copied-metadata") }],
  ["fixed-unbuilt-made-effectful", { policy: (s) => replaceOnce(s, fixedBodyAnchor,
    '    const handler = function fixedUnbuiltRoute(_req, res) {\n      globalThis.__uid1620_unbuilt_effect = true;\n      res.status(response.status).json(frozenBody);\n    };', "effectful-unbuilt") }],
  ["unbuilt-direct-filesystem-write", { policy: sequence(addFsImport, (s) => replaceOnce(s, fixedBodyAnchor,
    '    const handler = function fixedUnbuiltRoute(_req, res) {\n      fs.writeFileSync(process.env.UID1620_EFFECT_FILE, "effect");\n      res.status(response.status).json(frozenBody);\n    };', "direct-fs")) }],
  ["unbuilt-aliased-filesystem-write", { policy: sequence(addFsImport, (s) => replaceOnce(s, fixedBodyAnchor,
    '    const handler = function fixedUnbuiltRoute(_req, res) {\n      const write = fs.writeFileSync; write(process.env.UID1620_EFFECT_FILE, "effect");\n      res.status(response.status).json(frozenBody);\n    };', "aliased-fs")) }],
  ["unbuilt-computed-filesystem-write", { policy: sequence(addFsImport, (s) => replaceOnce(s, fixedBodyAnchor,
    '    const handler = function fixedUnbuiltRoute(_req, res) {\n      fs["writeFileSync"](process.env.UID1620_EFFECT_FILE, "effect");\n      res.status(response.status).json(frozenBody);\n    };', "computed-fs")) }],
  ["unbuilt-helper-filesystem-write", { policy: sequence(addFsImport,
    (s) => replaceOnce(s, "const AUTHORITY_CLASSES", 'const uid1620Write = () => fs.writeFileSync(process.env.UID1620_EFFECT_FILE, "effect");\nconst AUTHORITY_CLASSES', "helper-definition"),
    (s) => replaceOnce(s, fixedBodyAnchor,
      '    const handler = function fixedUnbuiltRoute(_req, res) {\n      uid1620Write();\n      res.status(response.status).json(frozenBody);\n    };', "helper-call")) }],
  ["unbuilt-unknown-function-call", { policy: (s) => replaceOnce(s, fixedBodyAnchor,
    '    const handler = function fixedUnbuiltRoute(_req, res) {\n      uid1620UnknownFunction();\n      res.status(response.status).json(frozenBody);\n    };', "unknown-call") }],
  ["handler-appended-behind-unbuilt", { policy: (s) => replaceOnce(s,
    '    if (expected.authorityClass === "unbuilt" && handlers.length !== 1) {',
    '    if (false && expected.authorityClass === "unbuilt" && handlers.length !== 1) {', "appended-handler") }],
  ["fixed-unbuilt-handler-replaced", { policy: (s) => replaceOnce(s,
    "    const actual = wrappers.get(handlers[0]?.handle);",
    '    const actual = wrappers.get(handlers[0]?.handle) || (expected.authorityClass === "unbuilt" && handlers[0]?.handle?.name === "fixedUnbuiltRoute" ? expected : undefined);',
    "replaced-unbuilt") }],
  ["cross-registry-policy", { policy: sequence(
    (s) => replaceOnce(s, "const freezeStrings = (values) => Object.freeze([...values]);",
      "const freezeStrings = (values) => Object.freeze([...values]);\nconst sharedPolicyIdentity = new WeakSet();", "shared-brand-definition"),
    (s) => replaceOnce(s, "  const policyIdentity = new WeakSet();", "  const policyIdentity = sharedPolicyIdentity;", "shared-brand-use")) }],
  ["measurement-skips-mutating-route", { registration: (s) => replaceOnce(s,
    "    measuredKeys.add(key);", '    if (key !== "PUT /cap") measuredKeys.add(key);', "skipped-measurement") }],
  ["duplicate-policy-declaration-collapsed", { policy: (s) => replaceOnce(s,
    "      if (policies.has(key)) {\n        duplicateDeclarations.push(Object.freeze({ key, firstIndex: entries.findIndex((row) => row?.[0] === key), duplicateIndex: index }));\n        continue;\n      }",
    "      if (policies.has(key)) { policies.set(key, policy); continue; }", "duplicate-collapse") }],
  ["duplicate-router-registration-ignored", { registration: (s) => replaceOnce(s,
    "    && duplicateRoutes.length === 0", "    && true", "duplicate-route-ignore") }],
];

function copySubject(name, transforms = {}) {
  const subject = path.join(root, name, "server");
  fs.mkdirSync(subject, { recursive: true });
  fs.cpSync(path.join(APP, "shared"), path.join(root, name, "shared"), { recursive: true });
  for (const [part, source] of Object.entries({ policy: POLICY, capabilities: CAPABILITIES, registration: REGISTRATION })) {
    const before = fs.readFileSync(source, "utf8").replace(/\r\n/g, "\n");
    const after = transforms[part] ? transforms[part](before) : before;
    if (transforms[part]) assert.notEqual(after, before, `${name}: mutation did not alter ${part}`);
    fs.writeFileSync(path.join(subject, path.basename(source)), after);
  }
  return subject;
}

async function runProbe(name, transforms) {
  const subject = copySubject(name, transforms);
  const marker = path.join(effects, `${name}.txt`);
  const child = spawn(process.execPath, [PROBE, subject, marker], {
    cwd: APP,
    env: { ...process.env, UID1620_EFFECT_FILE: marker, ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${trap.address().port}`) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  children.delete(child);
  return { code, output, markerExists: fs.existsSync(marker) };
}

try {
  await new Promise((resolve, reject) => { trap.once("error", reject); trap.listen(0, "127.0.0.1", resolve); });
  const control = await runProbe("unmodified-control", {});
  if (control.code === 0 && !control.markerExists) { pass += 1; console.log("PASS unmodified trusted-boundary control"); }
  else { fail += 1; console.log(`FAIL unmodified trusted-boundary control\n${control.output}`); }

  for (const [name, transforms] of mutants) {
    const result = await runProbe(name, transforms);
    if (result.code !== 0) { pass += 1; console.log(`PASS killed mutant: ${name}`); }
    else { fail += 1; console.log(`FAIL surviving mutant: ${name}\n${result.output}`); }
  }
} finally {
  for (const child of children) child.kill("SIGKILL");
  if (trap.listening) await new Promise((resolve) => trap.close(resolve));
  const resolvedRoot = path.resolve(root);
  assert.equal(path.dirname(resolvedRoot), path.resolve(os.tmpdir()), "temporary mutation root escaped the OS temp directory");
  fs.rmSync(resolvedRoot, { recursive: true, force: true });
}

for (const [file, hash] of originals) {
  const after = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (after === hash) { pass += 1; console.log(`PASS tracked subject unchanged: ${path.relative(APP, file)}`); }
  else { fail += 1; console.log(`FAIL tracked subject changed: ${path.relative(APP, file)}`); }
}
const finalStatus = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" }).stdout;
if (finalStatus === initialStatus) { pass += 1; console.log("PASS worktree status unchanged by mutation suite"); }
else { fail += 1; console.log("FAIL mutation suite contaminated the worktree"); }
if (odooCalls === 0) { pass += 1; console.log("PASS loopback Odoo trap observed zero calls"); }
else { fail += 1; console.log(`FAIL loopback Odoo trap observed ${odooCalls} call(s)`); }
if (!fs.existsSync(root) && children.size === 0) { pass += 1; console.log("PASS all temporary files and processes removed"); }
else { fail += 1; console.log("FAIL temporary mutation resources remain"); }

console.log(`UID 1620 trusted-boundary mutation suite: ${pass}/${pass + fail} checks pass; ${mutants.length}/${mutants.length} mutants required`);
process.exit(fail ? 1 : 0);
