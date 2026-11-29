// MUTANT APPLIER for docs/notification-read-state-matrix.mjs (tickets 1878 and 1888).
//
// Each mutant reverts ONE piece of the fix on a SCRATCH COPY of the tree under test (server/, shared/, package*.json,
// node_modules junctioned), never on the checkout. The anchor must match exactly once (line endings ignored) and the
// written file must then contain the replacement; otherwise the mutant is NOT APPLIED and graded UNMEASURED, which is
// not a verdict. The matrix then runs against the copy (NRS_TREE) and the mutant is graded on the rows it owns:
//   KILLED       the matrix exits 1 and every row the mutant owns is red
//   PARTIAL      the matrix exits 1 and some, not all, owned rows are red (named)
//   WRONG-ROW    the matrix exits 1 but none of the owned rows is red
//   SURVIVED     the matrix exits 0
//   UNMEASURED   not applied, the matrix could not look (exit 2), or a scenario crashed
// The copy is restored after every mutant and verified byte-identical.
//
// Run: node docs/notification-read-state-mutants.mjs      Env: NRS_TREE (tree to copy; default this repo),
//      NRS_MUTANTS=id,id (a subset). Uses the matrix's ports (6094, 6095), one run at a time.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.env.NRS_TREE || path.join(HERE, ".."));
const MATRIX = path.join(HERE, "notification-read-state-matrix.mjs");
const ONLY = (process.env.NRS_MUTANTS || "").split(",").map((s) => s.trim()).filter(Boolean);

const MUTANTS = [
  // ── 5a / 1878 ──────────────────────────────────────────────────────────────────────────────────
  { id: "5a-rebind", piece: "5a rollback", what: "the rollback rebinds the const again (throws; nothing restored)",
    anchor: "    notifications.splice(0, notifications.length, ...priorNotifications);\n",
    replace: "    notifications = priorNotifications; /* mutant: 5a-rebind */\n",
    owns: ["B/B.scan", "B/B.tray", "B/B.disk", "B/B.seq"] },
  { id: "5a-no-restore", piece: "5a rollback", what: "the in-place restore is removed (no throw, the unsaved row stays in memory)",
    anchor: "    notifications.splice(0, notifications.length, ...priorNotifications);\n",
    replace: "    /* mutant: 5a-no-restore */\n",
    owns: ["B/B.tray", "B/B.disk", "B/B.seq"] },
  { id: "5a-seen-always", piece: "5a runAutomations", what: "runAutomations marks tasks seen even when the push returned null",
    anchor: ", audience: \"managers\" })) {\n          fresh.forEach((t) => seen.add(t.id));\n",
    replace: ", audience: \"managers\" }), true) {\n          fresh.forEach((t) => seen.add(t.id)); /* mutant: 5a-seen-always */\n",
    owns: ["B/B.auto"] },
  // ── 5b / 1888 ──────────────────────────────────────────────────────────────────────────────────
  { id: "5b-push-no-readBy", piece: "5b entry shape", what: "a pushed row is born without readBy",
    anchor: "    read: false,   // legacy shared flag, never set now (1888)\n    readBy: {}     // 1888: { \"<accountId>\": ISO time } — per person\n",
    replace: "    read: false /* mutant: 5b-push-no-readBy */\n",
    owns: ["B/B.seq.shape"] },
  { id: "5b-loader-drops", piece: "5b loader", what: "the loader does not carry readBy (every row loads unread for everyone)",
    anchor: "      readBy,\n      read: e.read === true",
    replace: "      readBy: {}, /* mutant: 5b-loader-drops */\n      read: e.read === true",
    owns: ["A/A.L4.normalised", "A/A.restart"] },
  { id: "5b-loader-unfiltered", piece: "5b loader", what: "the loader keeps malformed readBy entries",
    anchor: "        if (String(asPositiveId(k)) === k && typeof v === \"string\" && Number.isFinite(Date.parse(v))) readBy[k] = v;\n",
    replace: "        if (true) readBy[k] = v; /* mutant: 5b-loader-unfiltered */\n",
    owns: ["A/A.L4.normalised"] },
  { id: "5b-get-legacy", piece: "5b GET", what: "GET's per-row read comes from the legacy shared flag",
    anchor: "return { ...row, read: notificationReadBy(n, req.account) }; };",
    replace: "return { ...row, read: n.read === true }; }; /* mutant: 5b-get-legacy */",
    owns: ["A/A.L1.legacyMulti", "A/A.one", "A/A.all"] },
  { id: "5b-unread-legacy", piece: "5b GET", what: "GET's unread count comes from the legacy shared flag",
    anchor: "unread: visible.filter((n) => !notificationReadBy(n, req.account)).length });",
    replace: "unread: visible.filter((n) => !n.read).length }); /* mutant: 5b-unread-legacy */",
    owns: ["A/A.one.unread"] },
  { id: "5b-get-leaks", piece: "5b GET", what: "GET sends readBy (who read what) to every recipient",
    anchor: "const forCaller = (n) => { const { readBy: _readBy, ...row } = n; return",
    replace: "const forCaller = (n) => { const row = { ...n }; /* mutant: 5b-get-leaks */ return",
    owns: ["A/A.nokey"] },
  { id: "5b-post-legacy", piece: "5b POST", what: "mark-read sets the shared flag again instead of the caller's readBy entry",
    anchor: "    n.readBy = { ...(n.readBy || {}), [me]: now };\n",
    replace: "    n.read = true; /* mutant: 5b-post-legacy */\n",
    owns: ["A/A.one", "A/A.disk"] },
  { id: "5b-post-no-rollback", piece: "5b POST", what: "mark-read ignores a failed save and answers ok (the pre-fix behaviour)",
    anchor: "    for (const [n, readBy] of prior) n.readBy = readBy;\n    res.status(500).json({ code: \"SAVE_FAILED\", error: \"The read state could not be saved. Nothing was marked read; try again.\" });\n    return;\n",
    replace: "    /* mutant: 5b-post-no-rollback */\n",
    owns: ["B/B.markfail", "B/B.disk.readBy"] },
  { id: "5b-post-no-restore", piece: "5b POST", what: "mark-read answers 500 on a failed save but keeps the change in memory",
    anchor: "    for (const [n, readBy] of prior) n.readBy = readBy;\n",
    replace: "    /* mutant: 5b-post-no-restore */\n",
    owns: ["B/B.markfail", "B/B.disk.readBy"] },
  { id: "5b-honour-off", piece: "5b legacy read", what: "a legacy read:true is not honoured on a single-recipient (targetAccountId) row",
    anchor: "  return n.read === true && asPositiveId(n.targetAccountId) === id;\n",
    replace: "  return false; /* mutant: 5b-honour-off */\n",
    owns: ["A/A.L2.legacyTarget"] },
  { id: "5b-honour-all", piece: "5b legacy read", what: "a legacy read:true is honoured on every row (the alternative migration choice)",
    anchor: "  return n.read === true && asPositiveId(n.targetAccountId) === id;\n",
    replace: "  return n.read === true; /* mutant: 5b-honour-all */\n",
    owns: ["A/A.L1.legacyMulti"] },
];

function treeCopy(src) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nrs-mutant-tree-"));
  for (const rel of ["server", "shared"]) fs.cpSync(path.join(src, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), fs.realpathSync(path.join(src, "node_modules"))], { stdio: "ignore" });
  return dir;
}
function removeTreeCopy(dir) {
  const nm = path.join(dir, "node_modules");
  try { execFileSync("cmd", ["/c", "rmdir", nm], { stdio: "ignore" }); } catch {}
  if (fs.existsSync(nm)) { console.error(`LEFT IN PLACE (junction still present, not deleting through it): ${dir}`); return; }
  fs.rmSync(dir, { recursive: true, force: true });
}

const copy = treeCopy(SRC);
const target = path.join(copy, "server", "index.js");
const ORIGINAL = fs.readFileSync(target, "utf8");
const EOL = ORIGINAL.includes("\r\n") ? "\r\n" : "\n";
const results = [];
let restoreFailed = null;
try {
  for (const m of MUTANTS.filter((x) => !ONLY.length || ONLY.includes(x.id))) {
    const anchor = m.anchor.replace(/\r?\n/g, EOL);
    const replace = m.replace.replace(/\r?\n/g, EOL);
    const n = ORIGINAL.split(anchor).length - 1;
    if (n !== 1) { results.push({ ...m, grade: "UNMEASURED", detail: `NOT APPLIED: the anchor matches ${n} time(s)` }); continue; }
    const mutated = ORIGINAL.replace(anchor, () => replace);
    fs.writeFileSync(target, mutated);
    const written = fs.readFileSync(target, "utf8");
    if (written === ORIGINAL || !written.includes(replace)) {
      fs.writeFileSync(target, ORIGINAL);
      results.push({ ...m, grade: "UNMEASURED", detail: "NOT APPLIED: the written file does not carry the replacement" });
      continue;
    }
    const out = path.join(os.tmpdir(), `nrs-mutant-${m.id}-${process.pid}.json`);
    let r;
    try {
      r = spawnSync(process.execPath, [MATRIX], { cwd: HERE, encoding: "utf8", timeout: 900_000, maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, NRS_TREE: copy, NRS_OUT: out, NRS_EXPECT: "change" } });
    } finally {
      fs.writeFileSync(target, ORIGINAL);
      if (fs.readFileSync(target, "utf8") !== ORIGINAL) restoreFailed = m.id;
    }
    let rows = [];
    try { rows = JSON.parse(fs.readFileSync(out, "utf8")).rows; } catch {}
    try { fs.rmSync(out, { force: true }); } catch {}
    const red = rows.filter((x) => !x.ok).map((x) => x.key);
    const ownedRed = m.owns.filter((k) => red.includes(k));
    let grade, detail;
    if (r.status === 0) { grade = "SURVIVED"; detail = "the matrix stayed green"; }
    else if (r.status !== 1 || !rows.length || red.some((k) => k.endsWith("/CRASH"))) {
      grade = "UNMEASURED"; detail = `matrix exit ${r.status}${r.error ? ` (${r.error.code || r.error.message})` : ""}; red: ${red.join(" ") || "-"}; ${(r.stderr || "").split("\n").filter(Boolean).slice(-2).join(" | ")}`;
    } else if (ownedRed.length === m.owns.length) { grade = "KILLED"; detail = `red: ${red.join(" ")}`; }
    else if (ownedRed.length) { grade = "PARTIAL"; detail = `owned rows still green: ${m.owns.filter((k) => !red.includes(k)).join(" ")}; red: ${red.join(" ")}`; }
    else { grade = "WRONG-ROW"; detail = `none of ${m.owns.join(" ")} red; red: ${red.join(" ")}`; }
    results.push({ ...m, grade, detail });
    console.log(`  ${grade.padEnd(10)} ${m.id}`);
  }
} finally {
  if (fs.readFileSync(target, "utf8") !== ORIGINAL) restoreFailed = restoreFailed || "final";
  removeTreeCopy(copy);
}

console.log(`\nnotification read-state mutants — tree ${SRC} (copied; the checkout is never edited)\n`);
for (const r of results) console.log(`  ${r.grade.padEnd(10)} ${r.id.padEnd(22)} [${r.piece}] ${r.what}\n             owns ${r.owns.join(" ")}\n             ${r.detail}`);
const killed = results.filter((r) => r.grade === "KILLED").length;
console.log(`\n  ${killed}/${results.length} killed`);
if (restoreFailed) { console.log(`  *** the scratch copy was not restored after ${restoreFailed} ***`); process.exit(2); }
process.exit(results.length && killed === results.length ? 0 : 1);
