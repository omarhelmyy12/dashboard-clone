// Ticket 1866 — the mutant applier for the closing sign-off fix. Each mutant reverts ONE piece of the fix on a scratch
// copy of this tree (the anchor must occur exactly once, and the copy must no longer contain it), then runs the suite
// that should catch it against the copy. Predictions are written below, before any run; a mismatch is reported, never
// edited away. Run: node docs/closing-signoff-mutants.mjs   (env CSM_ONLY=M-a,M-b to run some)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAIN = "docs/closing-signoff-main-path.mjs"; const RENDER = "docs/uid1722-1729-rendered-browser.mjs";
// Row labels of docs/closing-signoff-main-path.mjs, abbreviated to their start.
const R = {
  screen: "the screen is told #13 signs August", other: "another Tax Supervisor", manager: "the Tax Manager who is not",
  month: "the September period does not match", nothingStored: "nothing is stored by the refusals", sign: "the Project Manager signs the August closing",
  stored: "one durable sign-off row", audit: "the sign-off wrote its audit entry", notice: "one closing_signed notice", reach: "the notice reaches the Administrator",
  again: "a second sign-off of the same closing", crm: "the CRM delivery row's August closing",
};
const MUTANTS = [
  { id: "M-a", why: "the form passes the engagement row where the submit event belongs (the original fault)", file: "src/components/views/ClosingsView.jsx",
    from: "onSubmit={(event) => submitClosingSignoff(event, e, c, closingDrill.ym)}", to: "onSubmit={(event) => submitClosingSignoff(e, e, c, closingDrill.ym)}",
    suite: RENDER, predict: ["assigned closing manager submits the form"] },
  { id: "M-b", why: "the route compares the deadline's month again", file: "server/index.js",
    from: "const namePeriod = closingPeriodOfMilestone(milestone?.name);", to: "const namePeriod = typeof milestone?.deadline === \"string\" ? milestone.deadline.slice(0, 7) : null;",
    suite: MAIN, predict: [R.month, R.nothingStored, R.sign, R.stored, R.again, R.crm] },
  { id: "M-c", why: "the route asks the old CRM's workflow store for the Project Manager again", file: "server/index.js",
    from: "  if (closingPmAccountId(projectId, period, companyId) !== Number(req.account?.id)) {", to: "  if (projectManagerAccountId(projectId) !== Number(req.account?.id)) {",
    suite: MAIN, predict: [R.month, R.sign, R.stored, R.audit, R.notice, R.reach, R.again] },
  { id: "M-c2", why: "the Closings screen is not told who signs each month", file: "server/index.js",
    from: "    ? Object.fromEntries(periods.map((ym) => [ym, closingPmAccountId(eng.projectId, ym, closingCompany)])) : {};", to: "    ? {} : {};",
    suite: MAIN, predict: [R.screen] },
  { id: "M-d", why: "a sign-off sends no notice", file: "server/index.js",
    from: "    notice = pushNotification({ type: \"closing_signed\",", to: "    notice = null && pushNotification({ type: \"closing_signed\",",
    suite: MAIN, predict: [R.notice, R.reach] },
  { id: "M-e", why: "the closing's Project Manager does not see the project (the Odoo owner is still the old manager)", file: "server/index.js",
    from: "      if ([ymCurrent(), ymAdd(ymCurrent(), -1)].some((ym) => closingPmAccountId(eng.projectId, ym, account?.companyId) === Number(account?.id))) ids.add(Number(eng.projectId));",
    to: "      if (false) ids.add(Number(eng.projectId));",
    // The engagements list still shows the legacy row: it admits rows by client too, and the CRM row makes client 501
    // visible. The notice, filtered by the project, does not reach the Project Manager.
    suite: MAIN, predict: [R.reach] },
];

function copyTree() {
  // Beside this tree, not in the temp folder: the rendered suite's Vite could not serve a copy on another drive than its
  // node_modules (measured: the page never rendered from %TEMP% on C: with node_modules on D:).
  const dir = fs.mkdtempSync(path.join(path.dirname(SRC), "closing-mut-"));
  for (const rel of ["server", "shared", "src", "docs", "public"]) if (fs.existsSync(path.join(SRC, rel))) fs.cpSync(path.join(SRC, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json", "index.html", "vite.config.js", "vite.config.mjs"]) if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), path.join(SRC, "node_modules")], { stdio: "ignore" });
  return dir;
}
function removeTree(dir) {
  try { execFileSync("cmd", ["/c", "rmdir", path.join(dir, "node_modules")], { stdio: "ignore" }); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
}
const failingRows = (out) => out.split(/\r?\n/).filter((l) => /^FAIL /.test(l)).map((l) => l.slice(5))
  .concat((/AssertionError \[ERR_ASSERTION\]: (.+)/.exec(out) || [])[1] ? [(/AssertionError \[ERR_ASSERTION\]: (.+)/.exec(out))[1]] : []);

const only = process.env.CSM_ONLY ? new Set(process.env.CSM_ONLY.split(",")) : null;
let mismatches = 0; let ran = 0;
for (const m of MUTANTS) {
  if (only && !only.has(m.id)) continue;
  const dir = copyTree();
  try {
    const file = path.join(dir, m.file); let text = fs.readFileSync(file, "utf8"); const crlf = text.includes("\r\n"); if (crlf) text = text.replace(/\r\n/g, "\n");
    const n = text.split(m.from).length - 1;
    if (n !== 1) { console.log(`NOT APPLIED ${m.id}: the anchor occurs ${n} times (not a verdict)`); mismatches += 1; continue; }
    text = text.replace(m.from, () => m.to);
    if (text.includes(m.from)) { console.log(`NOT APPLIED ${m.id}: the copy still contains the anchor (not a verdict)`); mismatches += 1; continue; }
    fs.writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text);
    const suitePath = path.join(dir, m.suite);
    const r = spawnSync(process.execPath, [suitePath], { cwd: dir, encoding: "utf8", env: { ...process.env, CSM_TREE: dir }, timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
    const out = `${r.stdout || ""}\n${r.stderr || ""}`; ran += 1;
    const red = failingRows(out);
    const hit = m.predict.every((p) => red.some((row) => row.startsWith(p)));
    const extra = red.filter((row) => !m.predict.some((p) => row.startsWith(p)));
    const killed = r.status !== 0;
    const exact = killed && hit && !extra.length;
    if (!exact) mismatches += 1;
    console.log(`${exact ? "KILLED  " : "MISMATCH"} ${m.id}: ${m.why}`);
    console.log(`   exit ${r.status}; predicted red ${JSON.stringify(m.predict)}`);
    console.log(`   observed red ${JSON.stringify(red.map((row) => row.slice(0, 70)))}`);
    if (!red.length) console.log(`   (no named row failed; the suite output ends:)\n${out.trim().split(/\r?\n/).slice(-8).map((l) => `     | ${l.slice(0, 160)}`).join("\n")}`);
  } finally { removeTree(dir); }
}
console.log(`closing sign-off mutants: ${ran} run, ${ran - mismatches < 0 ? 0 : ran - mismatches} killed on exactly their predicted rows, ${mismatches} mismatch(es) or not applied`);
process.exit(mismatches ? 1 : 0);
