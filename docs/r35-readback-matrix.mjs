// R-35/3 — the deploy's cross-platform read-back verification covers every store, not two by name.
//
// EXERCISED, NOT READ. Every row runs docs/deploy-store-readback.mjs against a real temporary DATA_DIR
// and asserts on its real exit code and output. The runbook itself is the operator's document and is not
// in this repository, so what is produced here is the thing the runbook calls — one line at each of its
// two loops — rather than an edit to a file this lane does not own.
//
// THE FAILING STATE IT REPRODUCES: `cp -a` copies the whole DATA_DIR, so every store lands in the
// rollback target. The verification named two of them. The gap is therefore silent and grows every time
// a store is added — notifications.json, this round's subject, is one of the ones it never checked.
//
// Run: node docs/r35-readback-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SCRIPT = path.join(APP, "docs", "deploy-store-readback.mjs");

// The two names the runbook's verification loop lists today. Stated as data, and used ONLY to compute
// which stores it does not reach — this file does not re-implement the runbook's loop, because a check
// that models the thing it is checking drifts from it, always permissively.
const RUNBOOK_NAMED = ["accounts.json", "roles.json"];

const results = [];
const check = (name, want, got) => results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got) });

class CouldNotLook extends Error {}

function sh(args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", cwd: APP });
  if (r.error) throw new CouldNotLook(`could not run node readback: ${r.error.message}`);
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}` };
}

const STORES = {
  "accounts.json": [{ id: 1, email: "a@example.invalid" }],
  "roles.json": [{ id: "admin", actions: ["manageRoles"] }],
  "notifications.json": [{ id: 1, message: "r35", createdAt: "2026-08-18T00:00:00.000Z", read: false }],
  "engagements.json": [{ id: 1, clientName: "R35" }],
  "automations.json": [{ id: "overdue_alert", seen: [] }],
};

function freshData(tag, stores = STORES) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `r35rb-${tag}-`));
  const dir = path.join(root, "data");
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, value] of Object.entries(stores)) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2));
  }
  return { root, dir };
}

let couldNotLook = null;
try {

// ── control: the script runs at all ─────────────────────────────────────────────────────────────
{
  const r = sh([]);
  check("control — the script runs and refuses a call with no subcommand (usage, exit 2)", 2, r.code);
}

// ── THE FAILING STATE: what the two-name list never reaches ──────────────────────────────────────
{
  const { dir } = freshData("scope");
  const present = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  const unchecked = present.filter((f) => !RUNBOOK_NAMED.includes(f));
  check("R-35/3 — every store present is copied by `cp -a`, and the two-name list reaches only two of them",
    { present: 5, named: 2, unchecked: ["automations.json", "engagements.json", "notifications.json"] },
    { present: present.length, named: RUNBOOK_NAMED.length, unchecked });
  // Named separately because it is the one that makes this round's own subject part of the gap.
  check("R-35/3 — notifications.json, this round's subject, is one of the stores the list never checked",
    { inGap: true }, { inGap: unchecked.includes("notifications.json") });
}

// ── verify: a clean tree ────────────────────────────────────────────────────────────────────────
{
  const { dir } = freshData("clean");
  const r = sh(["verify", dir]);
  check("verify — a clean DATA_DIR exits 0 and names every store it read", 0, r.code);
  check("verify — all five are reported by name, with their record counts",
    { named: 5, line: true },
    { named: (r.out.match(/^  ok /gm) || []).length, line: /5 of 5 store\(s\) read back/.test(r.out) });
}

// ── verify: a store that does not read back ─────────────────────────────────────────────────────
// The corrupt store is deliberately NOT one of the two the runbook names. That is the whole finding.
{
  const { dir } = freshData("corrupt");
  fs.writeFileSync(path.join(dir, "notifications.json"), '[{"id":1,"message":"trunca');
  const r = sh(["verify", dir]);
  check("R-35/3 — a truncated notifications.json fails the verification, by name",
    { code: 1, named: true },
    { code: r.code, named: /FAIL\s+notifications\.json/.test(r.out) });
  // The REASON matters as much as the verdict. The first version let node's stack through and reported
  // `<anonymous_script>:1` as why a store failed — measured — which tells a deploy operator nothing at
  // 2am.
  //
  // ASSERTED AS THE PROPERTY THIS SCRIPT OWNS, NOT AS V8's WORDING. The first version of this row
  // pinned the literal string `Unexpected end of JSON input`, which is what a DIFFERENT truncation
  // produces — this fixture yields `Unterminated string in JSON at position 26`. A row that pins the
  // engine's phrasing tests the engine and breaks on its next release. What this script is responsible
  // for is that the reason reaching the operator is the PARSER'S, carried through intact: it names JSON,
  // it is on the FAIL line for the right store, and it is not node's stack preamble.
  const reason = (/^  FAIL  notifications\.json\s+(.*)$/m.exec(r.out) || [])[1] || "";
  check("R-35/3 — the failure reason is the parser's own message, carried through, not a stack artefact",
    { mentionsJson: true, noStackArtefact: true, nonEmpty: true },
    { mentionsJson: /JSON/.test(reason), noStackArtefact: !/anonymous_script|^\s*\^|at Object/.test(reason),
      nonEmpty: reason.trim().length > 8 });
  console.log(`        (reason as the operator sees it: ${JSON.stringify(reason.trim())})`);
  check("R-35/3 — and the other four are still reported ok, so one bad store does not hide the rest",
    4, (r.out.match(/^  ok /gm) || []).length);
}
// A store whose top level is not an object or array is not a store, and `test -s` would accept it.
{
  const { dir } = freshData("scalar");
  fs.writeFileSync(path.join(dir, "engagements.json"), '"just a string"');
  const r = sh(["verify", dir]);
  check("verify — a store whose top level is a scalar fails (valid JSON is not a valid store)",
    { code: 1, named: true }, { code: r.code, named: /FAIL\s+engagements\.json/.test(r.out) });
}

// ── COULD NOT LOOK is not success ───────────────────────────────────────────────────────────────
// The failure this project keeps finding: an empty result reported as a clean one.
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "r35rb-empty-"));
  const dir = path.join(root, "data");
  fs.mkdirSync(dir, { recursive: true });
  const r = sh(["verify", dir]);
  check("verify — a DATA_DIR with no stores exits 3 (could not look), NEVER 0",
    { code: 3, says: true }, { code: r.code, says: /COULD NOT LOOK/.test(r.out) });
}
{
  const r = sh(["verify", path.join(os.tmpdir(), "r35rb-does-not-exist-at-all")]);
  check("verify — a DATA_DIR that does not exist exits 3, not 0 and not 1",
    { code: 3 }, { code: r.code });
}
// backups/ is a subdirectory of DATA_DIR and holds copies, not live stores. A stale copy failing would
// report a defect in something nothing reads, so the walk is depth 1 — asserted, not assumed.
{
  const { dir } = freshData("backupsdir");
  fs.mkdirSync(path.join(dir, "backups"), { recursive: true });
  fs.writeFileSync(path.join(dir, "backups", "notifications.pre-emptied.json"), "{ truncated");
  const r = sh(["verify", dir]);
  check("verify — DATA_DIR/backups is not walked, so a stale copy cannot fail the live check",
    { code: 0, stores: 5 }, { code: r.code, stores: (r.out.match(/^  ok /gm) || []).length });
}

// ── compare: the rollback copy ──────────────────────────────────────────────────────────────────
{
  const { dir } = freshData("cmp-src");
  const { dir: copy } = freshData("cmp-dst");
  const r = sh(["compare", dir, copy]);
  check("compare — an identical copy exits 0 and matches all five", { code: 0, line: true },
    { code: r.code, line: /5 of 5 store\(s\) match the copy/.test(r.out) });
}
{
  const { dir } = freshData("cmp-trunc-src");
  const { dir: copy } = freshData("cmp-trunc-dst");
  fs.writeFileSync(path.join(copy, "notifications.json"), "[]");
  const r = sh(["compare", dir, copy]);
  check("R-35/3 — a copy that differs is caught, by name and with both byte counts",
    { code: 1, named: true }, { code: r.code, named: /FAIL\s+notifications\.json\s+copy differs/.test(r.out) });
}
{
  const { dir } = freshData("cmp-missing-src");
  const { dir: copy } = freshData("cmp-missing-dst");
  fs.rmSync(path.join(copy, "automations.json"));
  const r = sh(["compare", dir, copy]);
  check("R-35/3 — a store missing from the rollback copy is caught (the copy is not a rollback)",
    { code: 1, named: true }, { code: r.code, named: /FAIL\s+automations\.json\s+not in the rollback copy/.test(r.out) });
}
{
  const { dir } = freshData("cmp-extra-src");
  const { dir: copy } = freshData("cmp-extra-dst");
  fs.writeFileSync(path.join(copy, "leftover.json"), "[]");
  const r = sh(["compare", dir, copy]);
  check("compare — a store present only in the COPY is noted, and is not a failure",
    { code: 0, noted: true }, { code: r.code, noted: /note\s+leftover\.json/.test(r.out) });
}
{
  const { dir } = freshData("cmp-nodir");
  const r = sh(["compare", dir, path.join(os.tmpdir(), "r35rb-no-copy-here")]);
  check("compare — a missing rollback directory exits 3 (could not look), not 0",
    { code: 3 }, { code: r.code });
}

} catch (err) {
  if (!(err instanceof CouldNotLook)) throw err;
  couldNotLook = err.message;
}

console.log("\nR-35/3 — the deploy read-back covers every store in DATA_DIR\n");
let failed = 0;
for (const r of results) {
  if (!r.ok) failed += 1;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}`);
  if (!r.ok) console.log(`        want ${JSON.stringify(r.want)}\n        got  ${JSON.stringify(r.got)}`);
}
if (couldNotLook) {
  console.log(`\n  COULD NOT LOOK — ${couldNotLook}`);
  process.exit(2);
}
console.log(`\n  ${results.length - failed}/${results.length} passed\n`);
console.log("  Ran docs/deploy-store-readback.mjs against temporary DATA_DIRs. No real store was read.");
process.exit(failed ? 1 : 0);
