// DEFAULT-DENY — "every declared route still works for every role that held it before", MEASURED.
//
// 71/71 declared means nothing breaks in theory. This drives it: all seven scoped templates (every template
// without firmWideAccess), and a client (the write check covers clients too), fire every declared non-GET
// route (the base's 71; since round 7 the fix declares 83: 63 of the base's plus the new CRM's 20), on the BASE (no write backstop)
// and on the FIX, against the LIVE role snapshot. A pair that COMPLETEs or is REACHED on the base and is
// anything else on the fix is a regression. The effect is compared as well as the status: every DATA_DIR
// file's hash before/after each request, and every Odoo write the loopback mock received.
//
// Guards, so a green run cannot be vacuous:
//   - the fix's boot log must carry the [default-deny] line and the base's must not (else the trees are swapped)
//   - control C1, an UNDECLARED write, must be refused by the backstop on the fix and not on the base, for every
//     template (else "zero regressions" could mean the backstop never ran)
//   - every declared key must be fired exactly once per run (coverage), and every run must have written its JSON
//
// Run:  node docs/default-deny-seven-templates-run.mjs
// Env:  DDS_FIX (default this tree), DDS_BASE (default D:/r44-1b-base), DDS_PORT (5630; uses 16 ports),
//       DDS_OUT (default a fresh temp dir)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.resolve(process.env.DDS_FIX || path.join(HERE, ".."));
const BASE = path.resolve(process.env.DDS_BASE || "D:/r44-1b-base");
const PORT = Number(process.env.DDS_PORT || 5630);
const OUT = process.env.DDS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "dds-out-"));
const HARNESS = path.join(HERE, "default-deny-seven-templates.mjs");
// The seven scoped templates, and since the write check now covers clients too, the client. A client's
// undeclared write is refused FIRST by clientDefaultDeny (CLIENT_FORBIDDEN), so its positive control is
// "refused on both trees", not the backstop's code.
const TEMPLATES = ["staff_basic", "staff_senior", "staff_oversight", "operations_manager", "crm_executive", "brand_partnerships", "business_operations", "client"];

const runOne = (tree, label, t, port) => new Promise((resolve) => {
  const log = fs.openSync(path.join(OUT, `${label}__${t}.log`), "w");
  const p = spawn(process.execPath, [HARNESS, t, String(port), String(port + 1), tree, label, OUT], { stdio: ["ignore", log, log] });
  p.on("exit", (code) => { fs.closeSync(log); resolve({ label, t, code }); });
});
const failures = [];
for (const [tree, label] of [[BASE, "base"], [FIX, "fix"]]) {
  const done = await Promise.all(TEMPLATES.map((t, i) => runOne(tree, label, t, PORT + 2 * i)));
  for (const d of done) if (d.code !== 0) failures.push(`COULD NOT LOOK: ${d.label} ${d.t} exited ${d.code} (see ${path.join(OUT, `${d.label}__${d.t}.log`)})`);
}
if (failures.length) { failures.forEach((f) => console.error(f)); process.exit(2); }

const ok = new Set(["COMPLETE", "REACHED"]);
// Round 7 retired the old CRM screen: exactly these eight keys. The base still declares them; the fix must not,
// and the harness no longer fires them. A base-only key in this set is listed as "retired on fix"; any other
// base-only key still fails.
const RETIRED = new Set([
  "POST /integrations/odoo/crm",
  "PATCH /integrations/odoo/crm/:id",
  "POST /integrations/odoo/crm/:id/activities",
  "PATCH /integrations/odoo/activities/:msgId",
  "DELETE /integrations/odoo/activities/:msgId",
  "POST /integrations/odoo/crm/:id/lost",
  "PATCH /integrations/odoo/crm/:id/stage",
  "DELETE /integrations/odoo/crm/:id",
]);
let pairs = 0, identical = 0, effectSame = 0;
const regressions = [], diffs = [], effectDiffs = [], newOnFix = [], retiredOnFix = new Set(), perT = {};
for (const t of TEMPLATES) {
  const b = JSON.parse(fs.readFileSync(path.join(OUT, `base__${t}.json`), "utf8"));
  const f = JSON.parse(fs.readFileSync(path.join(OUT, `fix__${t}.json`), "utf8"));
  if (!/\[default-deny\]/.test(f.defaultDeny || "")) failures.push(`fix ${t}: no [default-deny] boot line — is DDS_FIX the fix?`);
  if (b.defaultDeny) failures.push(`base ${t}: has a [default-deny] boot line — is DDS_BASE the base?`);
  for (const [lab, r] of [["base", b], ["fix", f]]) {
    // Round 7: on the BASE only, a RETIRED key is declared but no longer fired (its probe was deleted), so it
    // is taken out of the coverage sum and listed. On the fix a RETIRED key stays a coverage failure.
    const unfiredRetired = lab === "base" ? r.missing.filter((k) => RETIRED.has(k)) : [];
    const missing = r.missing.filter((k) => !unfiredRetired.includes(k));
    unfiredRetired.forEach((k) => retiredOnFix.add(k));
    if (missing.length || r.dup.length || r.rows.length !== r.declared - unfiredRetired.length) failures.push(`${lab} ${t}: coverage — declared ${r.declared}, fired ${r.rows.length}, missing ${JSON.stringify(missing)}, retired (not fired) ${JSON.stringify(unfiredRetired)}, duplicate ${JSON.stringify(r.dup)}`);
  }
  for (const s of f.rows) if (RETIRED.has(s.key)) failures.push(`fix ${t} ${s.key}: a retired route was fired and matched a declaration on the fix`);
  const cb = b.controls.find((c) => c.id === "C1-undeclared"), cf = f.controls.find((c) => c.id === "C1-undeclared");
  if (t === "client") {
    if (cf?.status !== 403 || cb?.status !== 403) failures.push(`client: positive control C1 must be refused on both trees (base ${cb?.status} ${cb?.code}, fix ${cf?.status} ${cf?.code})`);
  } else {
    if (cf?.code !== "SCOPE_FORBIDDEN_WRITE") failures.push(`fix ${t}: positive control C1 was not refused by the backstop (${cf?.status} ${cf?.code})`);
    if (cb?.code === "SCOPE_FORBIDDEN_WRITE") failures.push(`base ${t}: positive control C1 refused by a backstop the base should not have`);
  }
  const c = perT[t] = { roleKey: f.roleKey, base: {}, fix: {} };
  // Rows are paired by declared key. A key only the fix declares (a route added after the base, fired only
  // where declared) has nothing to regress from, so it is listed as new rather than compared.
  const fixByKey = new Map(f.rows.map((s) => [s.key, s]));
  for (const s of f.rows) if (!b.rows.some((r) => r.key === s.key)) newOnFix.push(`${t} ${s.key}: fix ${s.status} ${s.outcome} ${s.code || ""}`);
  b.rows.forEach((r) => {
    const s = fixByKey.get(r.key);
    if (!s && RETIRED.has(r.key)) { retiredOnFix.add(r.key); return; }   // round 7: listed, not a failure
    if (!s) { failures.push(`${t} ${r.key}: fired on the base, not on the fix`); return; }
    pairs += 1;
    c.base[r.outcome] = (c.base[r.outcome] || 0) + 1; c.fix[s.outcome] = (c.fix[s.outcome] || 0) + 1;
    if (r.status === s.status && r.code === s.code && r.outcome === s.outcome) identical += 1;
    else diffs.push(`${t} ${r.key}: base ${r.status} ${r.outcome} ${r.code || ""} | fix ${s.status} ${s.outcome} ${s.code || ""}`);
    if (ok.has(r.outcome) && !ok.has(s.outcome)) regressions.push(`${t} ${r.key}: base ${r.outcome} -> fix ${s.status} ${s.outcome} ${s.code || ""}`);
    if (JSON.stringify([r.filesChanged, r.odooWrites]) === JSON.stringify([s.filesChanged, s.odooWrites])) effectSame += 1;
    else effectDiffs.push(`${t} ${r.key}: base ${JSON.stringify([r.filesChanged, r.odooWrites])} | fix ${JSON.stringify([s.filesChanged, s.odooWrites])}`);
  });
}
for (const [t, c] of Object.entries(perT)) console.log(`${t.padEnd(20)} ${String(c.roleKey).padEnd(11)} base ${JSON.stringify(c.base)}  fix ${JSON.stringify(c.fix)}`);
console.log(`\npairs ${pairs} | identical (status, code, outcome) ${identical} | identical effect ${effectSame} | REGRESSIONS ${regressions.length} | new on fix ${newOnFix.length} | retired on fix ${retiredOnFix.size}`);
for (const n of newOnFix) console.log(`  new on fix ${n}`);
for (const k of retiredOnFix) console.log(`  retired on fix ${k}`);
for (const r of regressions) console.log(`  REGRESSION ${r}`);
for (const d of diffs) console.log(`  diff ${d}`);
for (const d of effectDiffs) console.log(`  effect diff ${d}`);
for (const f of failures) console.log(`  GUARD FAILED ${f}`);
console.log(`raw per-run logs and JSON: ${OUT}`);
process.exit(failures.length ? 2 : regressions.length ? 1 : 0);
