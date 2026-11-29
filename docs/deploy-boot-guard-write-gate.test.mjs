// UID 1740b/c — the deploy boot guard must FAIL the deploy unless the boot printed exactly one write-gate
// verdict line, and that line is — WHOLE — the permitted line for kozmandb. (1740c: the check compared
// substrings, and `verdict=PERMITTED; scheduled writes will refuse.` passed it; it now compares the whole
// line against a literal this test pins to the shipped builder.)
//
// Two levels, both running the SHIPPED script text (docs/deploy-boot-guard.sh, piped to `bash -s` exactly as
// the runbook pipes it, with CRLF normalised to LF as git stores it):
//
//   1. THE CHECK, via the script's own test entry point (--check-write-gate-log). The verdict lines are not
//      hand-typed: they come from the SHIPPED builder, imported from server/scheduled-odoo-target.mjs, so
//      the check is tested against the exact text the server prints. One case is synthetic and labelled so.
//
//   2. THE WHOLE GUARD, end to end, with systemctl / journalctl / sudo / ss / curl replaced by shims on
//      PATH and a fake journal. This proves the DEPLOY exits non-zero — not merely that a function prints
//      FAIL — and that in each failing case the only failing checks are the write-gate ones, so the failure
//      is attributable. The passing case is the non-vacuity control: under these shims every other check
//      passes, or a failing case would prove nothing.
//
// Exit: 0 all cases behave · 1 a case misbehaved · 2 could not look (no usable bash).
//
// WHICH BASH. Set BOOT_GUARD_BASH to a bash to force it. Otherwise, on Windows, Git Bash at its standard
// install path is preferred: launched from PowerShell, Node's PATH lookup for plain `bash` finds
// C:\Windows\System32\bash.exe — the WSL launcher — which fails here and makes this test report COULD NOT
// LOOK (the audit hit exactly that). Safe, but not a result. On Linux, `bash` is used.
//
// Run: node docs/deploy-boot-guard-write-gate.test.mjs     (after `npm ci`, from Git Bash or with BOOT_GUARD_BASH)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scheduledOdooTargetVerdictLine } from "../server/scheduled-odoo-target.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = fs.readFileSync(path.join(APP, "docs", "deploy-boot-guard.sh"), "utf8").replace(/\r\n/g, "\n");
// usr\bin\bash.exe, NOT bin\bash.exe: the latter is a launcher that prepends Git's own /usr/bin to PATH,
// which puts the real curl ahead of this test's shims (measured: every end-to-end row then saw curl 000).
const GIT_BASH = path.join(process.env.ProgramFiles || "C:\\Program Files", "Git", "usr", "bin", "bash.exe");
const BASH = process.env.BOOT_GUARD_BASH
  || (process.platform === "win32" && fs.existsSync(GIT_BASH) ? GIT_BASH : "bash");

const probe = spawnSync(BASH, ["--version"], { encoding: "utf8" });
if (probe.status !== 0) {
  console.log(`COULD NOT LOOK — '${BASH}' is not a usable bash (${probe.error?.message || probe.status}).`);
  console.log("  On Windows, run from Git Bash or set BOOT_GUARD_BASH to Git's bash.exe; the WSL launcher will not do. Exit 2.");
  process.exit(2);
}
console.log(`  bash: ${(probe.stdout || "").split("\n")[0]}`);

const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1740-bootguard-"));
process.on("exit", () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch {} });

let pass = 0, fail = 0;
const check = (name, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) console.log(`        want ${JSON.stringify(want)}\n        got  ${JSON.stringify(got)}`);
};

// Verdict lines from the SHIPPED builder — the exact text the server prints.
const line = (inputs) => scheduledOdooTargetVerdictLine(inputs).line;
const PERMITTED = line({ configured: true, baseUrl: "http://127.0.0.1:8069", database: "kozmandb" });
const UNSET = line({ configured: true, baseUrl: "http://127.0.0.1:8069", database: "" });
const WRONG_HOST = line({ configured: true, baseUrl: "http://odoo.example.invalid:8069", database: "kozmandb" });
const WRONG_DB = line({ configured: true, baseUrl: "http://127.0.0.1:8069", database: "otherdb" });
// SYNTHETIC: the shipped builder cannot print this while the allowlist is ["kozmandb"]. It stands for a
// future allowlist that admits another database — the guard must still demand kozmandb by name.
const PERMITTED_OTHER_DB = PERMITTED.replace("database=kozmandb;", "database=otherdb;");
// SYNTHETIC: the audit's tail gap — the verdict says PERMITTED but the consequence says refuse. The shipped
// builder cannot print this; a substring check for `verdict=PERMITTED;` passed it.
const PERMITTED_WRONG_TAIL = PERMITTED.replace("scheduled writes will run.", "scheduled writes will refuse.");
check("CONTROL — the shipped builder produces the lines this test relies on",
  { permitted: true, unsetRefused: true, wrongHostNamesKozmandb: true, wrongHostRefused: true },
  { permitted: /database=kozmandb; .*verdict=PERMITTED;/.test(PERMITTED), unsetRefused: /database=\(unset\); .*verdict=REFUSED/.test(UNSET),
    wrongHostNamesKozmandb: /database=kozmandb;/.test(WRONG_HOST), wrongHostRefused: /verdict=REFUSED \(ODOO_TARGET_UNAPPROVED/.test(WRONG_HOST) });

// The guard compares the WHOLE line against a literal. Ask the shipped script for that literal and require
// it to equal what the shipped builder prints for kozmandb, so the two can never drift apart silently: a
// wording change in the builder fails HERE, at build time, instead of failing a deploy.
const expected = spawnSync(BASH, ["-s", "--", "--print-expected-write-gate-line"], { input: SCRIPT, encoding: "utf8" });
check("CONTROL — the guard's expected line IS the shipped builder's permitted line for kozmandb",
  { exit: 0, line: PERMITTED }, { exit: expected.status, line: (expected.stdout || "").replace(/\r?\n$/, "") });

const J = (msg) => `Sep 18 10:00:02 test-odoo-server node[4242]: ${msg}`;
const journal = (...verdicts) => [
  J("[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED_BY_DEFAULT; state=disabled; source=none."),
  J("Audit consultancy API running on http://localhost:5000"),
  ...verdicts.map(J),
].join("\n") + "\n";

// ── LEVEL 1: the check, via the script's own test entry point ─────────────────────────────────────
const CASES = [
  ["one PERMITTED line naming kozmandb (the only passing case)", journal(PERMITTED), 0],
  ["no verdict line at all (the line was never printed)", journal(), 1],
  ["the verdict line printed TWICE", journal(PERMITTED, PERMITTED), 1],
  ["ODOO_DB unset — database=(unset), REFUSED", journal(UNSET), 1],
  ["WRONG HOST — names kozmandb but REFUSED (an unset-check would miss this)", journal(WRONG_HOST), 1],
  ["a database not on the allowlist — REFUSED", journal(WRONG_DB), 1],
  ["SYNTHETIC — PERMITTED, but on a database other than kozmandb", journal(PERMITTED_OTHER_DB), 1],
  ["SYNTHETIC TAIL — verdict=PERMITTED but 'scheduled writes will refuse.' (the audit's substring gap)", journal(PERMITTED_WRONG_TAIL), 1],
  ["an EMPTY log (the window missed the boot)", "", 1],
];
for (const [label, log, wantExit] of CASES) {
  const file = path.join(root, `case-${pass + fail}.log`);
  fs.writeFileSync(file, log);
  const r = spawnSync(BASH, ["-s", "--", "--check-write-gate-log", file], { input: SCRIPT, encoding: "utf8" });
  const verdict = /WRITE-GATE CHECK: (PASS|FAIL)/.exec(r.stdout || "")?.[1] || null;
  check(`CHECK — ${label}`, { exit: wantExit, verdict: wantExit ? "FAIL" : "PASS" }, { exit: r.status, verdict });
}

// ── LEVEL 2: the whole guard, end to end, with the system commands shimmed ────────────────────────
const shims = path.join(root, "bin");
fs.mkdirSync(shims);
const shim = (name, body) => { const f = path.join(shims, name); fs.writeFileSync(f, `#!/usr/bin/env bash\n${body}\n`); fs.chmodSync(f, 0o755); };
shim("sudo", 'exec "$@"');
shim("systemctl", `case "$*" in
  *is-active*) echo active ;;
  *MainPID*) echo 4242 ;;
  *NRestarts*) echo 0 ;;
  *ActiveEnterTimestamp*) echo "Thu 2026-09-18 10:00:00 UTC" ;;
  *) echo "" ;;
esac`);
shim("ss", `echo 'LISTEN 0 511 *:5000 *:* users:(("node",pid=4242,fd=20))'`);
shim("journalctl", 'cat "$FAKE_JOURNAL"');
shim("curl", `url=""; fmt=""; prev=""
for a in "$@"; do
  [ "$prev" = "-w" ] && fmt="$a"
  case "$a" in http*) url="$a" ;; esac
  prev="$a"
done
p="\${url#http://127.0.0.1:5000}"
case "$p" in
  /integrations/odoo/data) code=401; ct="application/json; charset=utf-8"; body='{"error":"Not authenticated. Please sign in.","code":"UNAUTHENTICATED"}' ;;
  /) code=200; ct="text/html; charset=utf-8"; body='<!doctype html><script type="module" src="/assets/index-Ab12.js"></script>' ;;
  /assets/index-Ab12.js) code=200; ct="application/javascript"; body='0' ;;
  *) code=200; ct="text/html; charset=utf-8"; body='<!doctype html>' ;;
esac
if [ -n "$fmt" ]; then fmt="\${fmt//'%{http_code}'/$code}"; fmt="\${fmt//'%{content_type}'/$ct}"; printf '%s' "$fmt"; else printf '%s' "$body"; fi`);

const sep = process.platform === "win32" ? ";" : ":";

// PRECONDITION for level 2: every shimmed command must resolve to THIS test's shim, not a real binary. If
// PATH order puts a real curl or systemctl first, the end-to-end rows would be judging the machine, not
// the guard — that is could-not-look, never a score.
{
  const shimDirName = path.basename(root);
  const env = { ...process.env, PATH: `${shims}${sep}${process.env.PATH}` };
  const r = spawnSync(BASH, ["-c", "for c in curl systemctl journalctl sudo ss; do command -v \"$c\" || echo \"MISSING:$c\"; done"], { encoding: "utf8", env });
  const resolved = (r.stdout || "").split(/\r?\n/).filter(Boolean);
  const foreign = resolved.filter((p) => !p.includes(shimDirName));
  if (r.status !== 0 || resolved.length !== 5 || foreign.length) {
    console.log(`\n  COULD NOT LOOK — the end-to-end level's shims do not resolve first under '${BASH}':`);
    console.log(`    ${resolved.join(" | ") || "(nothing resolved)"}`);
    console.log("  The guard would be judged against real system commands. Use Git's usr\\bin\\bash.exe (or bash on Linux). Exit 2.");
    process.exit(2);
  }
  console.log(`  shims resolve first: ${resolved.length}/5 under ${shimDirName}`);
}
const fullRun = (log) => {
  const jf = path.join(root, `journal-${pass + fail}.log`);
  fs.writeFileSync(jf, log);
  const env = { ...process.env, FAKE_JOURNAL: jf, PATH: `${shims}${sep}${process.env.PATH}` };
  const r = spawnSync(BASH, ["-s", "--"], { input: SCRIPT, encoding: "utf8", env });
  const out = r.stdout || "";
  const failLines = out.split("\n").filter((l) => /^\s*FAIL\s/.test(l)).map((l) => l.trim());
  return { exit: r.status, verdict: /BOOT GUARD: (PASS|FAIL)/.exec(out)?.[1] || null,
    otherFailures: failLines.filter((l) => !/write gate:/.test(l)), writeGateFailures: failLines.filter((l) => /write gate:/.test(l)).length > 0,
    out, err: r.stderr || "" };
};
// A GUARD row that fails prints the guard's own failing checks and the tail of its stderr. The shims are
// deterministic, so a non-write-gate failure under them can only be the environment (e.g. a process that
// failed to spawn); once, during a grader run, GUARD CONTROL went red and could not then be reproduced in
// 20 further runs. The next occurrence must carry its own diagnosis rather than leave a guess.
const explain = (r) => {
  console.log(`        guard exit=${r.exit}; failing checks: ${[...r.otherFailures, ...(r.writeGateFailures ? ["(write-gate checks)"] : [])].join(" | ") || "(none)"}`);
  const errTail = r.err.trim().split("\n").slice(-6).join(" ⏎ ");
  if (errTail) console.log(`        guard stderr (tail): ${errTail.slice(0, 400)}`);
};

const good = fullRun(journal(PERMITTED));
check("GUARD CONTROL — with one PERMITTED line, the WHOLE guard passes under the shims (every other check green)",
  { exit: 0, verdict: "PASS", otherFailures: [], writeGateFailures: false },
  { exit: good.exit, verdict: good.verdict, otherFailures: good.otherFailures, writeGateFailures: good.writeGateFailures });
if (good.exit !== 0 || good.otherFailures.length || good.writeGateFailures) explain(good);

for (const [label, log] of [
  ["the verdict line ABSENT", journal()],
  ["the verdict line DUPLICATED", journal(PERMITTED, PERMITTED)],
  ["the verdict REFUSED (ODOO_DB unset)", journal(UNSET)],
  ["the verdict REFUSED on a named database (wrong host)", journal(WRONG_HOST)],
  ["PERMITTED with the wrong tail ('will refuse')", journal(PERMITTED_WRONG_TAIL)],
]) {
  const r = fullRun(log);
  check(`GUARD — ${label}: the deploy FAILS, and only on the write-gate checks`,
    { exit: 1, verdict: "FAIL", otherFailures: [], writeGateFailures: true },
    { exit: r.exit, verdict: r.verdict, otherFailures: r.otherFailures, writeGateFailures: r.writeGateFailures });
  if (r.exit !== 1 || r.otherFailures.length || !r.writeGateFailures) explain(r);
}

console.log(`\n  ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
