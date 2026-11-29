// THE CRM PART OF THE CLEAN START, REHEARSED END TO END ON A COPY OF THE LIVE STORES (docs/crm-clean-start.md).
//
// What it does, in order (each step graded PASS/FAIL; the first failure stops the run, and the clean-up still runs):
//   1. Refuses, before it creates anything, unless: --out does not exist and lies outside OneDrive, the app tree and
//      the live copy; neither --out nor --live-copy holds a value this tool redacts in what it prints (the home folder,
//      the user name, an email, an account's or client's name as a word, the SMTP user or password; for --out also the
//      live copy's path as a prefix, as in D:\crm\live-run1), because the delete command it prints must name the real
//      folder, and --out holds none of " ' ` $ ! (they would break that command's quoting); --live-copy is a real
//      folder (not a link or junction) and holds only folders and regular files (a link would make the temp copy
//      write through it). So for the joint run both folders go on D:\ (for example D:\crm-rehearse\<UTC stamp> for
//      --out, beside F2a's D:\switch-copy), never under C:\Users\... (an agent's scratchpad or %TEMP% is refused).
//      Then it creates --out this user only (Windows: icacls /inheritance:r /grant:r "%USERNAME%:(OI)(CI)F", as
//      docs/switch-over-runbook.md F2a does; elsewhere mode 700) and prints the command that deletes it at once,
//      before any live data goes in. Hashes every file of --live-copy (dot-files included, recursively) into
//      out/live-copy.before.sha. The live copy is only ever READ: it is hashed again at the end, and any change is a FAIL.
//   2. PLAN on the live copy itself, with the app tree's own tool (tools/live/crm-clean-start.mjs plan): out/plan.json,
//      its printed summary in out/plan.txt, planSha256 (the fingerprint of the step list) and the counts.
//   3. A scrubbed copy in out/work/data (this user only): every file copied; in accounts.json every password hash made
//      unusable (the hash of a random secret nobody keeps) except account #1's, which gets this run's random password
//      (hashed by hashPassword, read from the app tree's server/index.js), and every invitation and reset token nulled;
//      in email-config.json (when there is one) the SMTP host, user and password blanked, so the server has no working
//      mail settings (its senders answer "SMTP not configured") and no copy of the SMTP password is made. Nothing else
//      changes (graded), no original hash is left (graded), and after the boot the server's own email-config answer
//      shows no host, no user and no password (graded).
//   4. A loopback Odoo mock (:6104) that records every call. Any method that is not a read (create, write, unlink,
//      copy, action_*, and every other one) is refused and is a FAIL. project.project read answers { id, active: false }
//      (archived) for the project of every PLANNED retire step and nothing ("not found") for any other id, except the
//      ids given in --odoo-active-projects, which it answers { id, active: true }. So the retire phase is rehearsed as
//      it will run AFTER the other lane's step 3 (the Odoo archive): that is the mock's assumption, not a measurement.
//   5. The app tree's server/index.js on the scrubbed copy (:6105), `node --import tools/live/preload-loopback.mjs
//      server/index.js`, with the settings live has after the switch-over (CRM_ROLLOUT=all, CRM_HANDOVER_ODOO_WRITES=on,
//      AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false), NODE_ENV=production, DOTENV_CONFIG_PATH naming a file that does not
//      exist, and every other variable a stand-in. Its [loopback] bind line is graded before any request; the boot
//      journal must hold no store=unavailable and no ABORTED; #1 signs in (the email read from the scrubbed copy, never
//      printed), which proves the server answering is this run's.
//   6. out/work/before: the scrubbed data right after the boot (the check mode's --before-dir).
//   7. Per phase (engagements, deals, retire, clients, in that order; --phases picks some): the console script emitted
//      by the tool's console mode, run by Node in a vm exactly as docs/crm-clean-start-matrix.mjs runs it (the shipped
//      script text, __crmFetch as the shim: base URL, session cookie, X-Forwarded-Proto https), with notifications.json
//      and audit-log.json diffed around every write; its output in out/phase-<p>.txt, its undo list in
//      out/undo-<p>.json; then the tool's check mode on the live temp DATA_DIR (--phase-done <p> --before-dir
//      out/work/before), in out/check-<p>.txt. A retire refused ROW_NOT_STALE or HANDOVER_NOT_DONE is a row stop (the
//      script goes on); each row stop is reported with its code and graded against what the plan says to expect for
//      that row under the mock's answers.
//   8. After all four: check --phase-done all, and the views as the matrix grades them (Clients, the pipeline, the
//      engagements, the handover queue, /today, /reports), and every Odoo call listed (0 writes).
//   9. The server stopped; the final data copied to out/after-stores (this user only) for the main builder's step 6;
//      the live copy hashed again (out/live-copy.after.sha); every port proved free.
//  10. out/REPORT.txt, printed too: what ran (the sha256 of this script, of the app tree's server/index.js with its git
//      blob id and whether it is HEAD's, of the tool and of the preload; the app tree's HEAD and every uncommitted path;
//      whether server/, src/, package.json and package-lock.json are as committed), planSha256, the counts, per phase
//      the steps, 2xx, row stops, stops and refusals, the checks' RESULT lines, the notifications gained per action, the
//      Odoo calls, the timings, the live-copy hash check, and the command that deletes out (it holds live data), printed
//      verbatim (never redacted: its path is proved to hold nothing redacted). Last line:
//      "crm-clean-start-rehearse: n PASS, m FAIL".
//
// IF THE RUN IS KILLED HARD (taskkill /F, a harness's stop, the host window closed): no handler runs and no REPORT is
// written, but the delete command was printed in step 1, before any live data went in. On Windows the server ends
// with this process: Node starts it (not detached) inside a job object that is closed, and its processes ended, when
// this process ends. Measured 27 Sep 2026 (Node 24): TerminateProcess of a run whose server was up freed 6105 within
// 6 ms, no REPORT written; the same run with the server spawned detached left it listening on 6105 until stopped by
// hand. Elsewhere (a SIGKILL on Linux or macOS) the server can outlive the run. Either way, before deleting the run
// folder check the port: PowerShell `Get-NetTCPConnection -LocalPort 6105 -State Listen | Select-Object
// OwningProcess`, or Git Bash `netstat -ano | grep ':6105 '`. If a process owns it, stop it (`Stop-Process -Id <pid>`,
// or `taskkill //PID <pid> //F` from Git Bash) and run the port command again (it must list nothing). Then delete the
// run folder with the command step 1 printed (it is the --out you gave). The next run refuses while 6104 or 6105 is
// taken, and says where to look.
//
// NOTHING LIVE: no host but 127.0.0.1 servers this run starts is contacted (ODOO_URL passes docs/lib/odoo-loopback.mjs);
// no real .env is read (and an app root that holds one is refused); ports 6104 and 6105 only, each proved free before
// and after (on error and on SIGINT/SIGTERM/SIGHUP too, where every process this run started is stopped first). Every
// line it prints or writes to a text file is redacted: the accounts' names and emails, the clients' names, the SMTP
// user and password, the user name and the home folder never appear; ids, counts, company ids, states and codes do.
// The one exception is the delete command, printed verbatim so that it works; step 1 refuses any --out whose path
// holds a redacted value, so it names nothing that is redacted.
//
// Usage:
//   node tools/crm-clean-start-rehearse.mjs --live-copy <dir> --out <new run dir> [--app <tree>] [--phases engagements,deals,retire,clients]
//     [--odoo-active-projects <project id,...>]
// --app defaults to the repository holding this file. --odoo-active-projects is for the synthetic run
// (docs/crm-clean-start-matrix.mjs --emit-synthetic): with 9991 the mock answers that project active, and row 91 stops
// 409 ROW_NOT_STALE as in the matrix's scenario B.
// Exit: 0 every row passed; 1 a row failed; 2 refused or could not run (arguments, a port, a boot, an interrupt).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "../docs/lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const PORTS = Object.freeze({ MOCK: 6104, SERVER: 6105 });
const PORT_LIST = Object.freeze(Object.values(PORTS));
// Characters that would break the delete command's quoting (Git Bash "...", history expansion; PowerShell '...').
const UNQUOTABLE_RE = /["'`$!]/;
const PHASES = Object.freeze(["engagements", "deals", "retire", "clients"]);
const STORE_FILES = Object.freeze(["crm-records.json", "crm-sequence.json", "engagements.json", "engagement-sequence.json"]);
// The fields that let a link set a password (tools/rehearse-switch-over.mjs TOKEN_FIELDS), and any other key named
// like a token.
const TOKEN_FIELDS = Object.freeze(["inviteToken", "inviteTokenHash", "passwordResetTokenHash"]);
const isTokenKey = (k) => TOKEN_FIELDS.includes(k) || /Token(Hash)?$/.test(k);
// The one allowlisted database and the company-pair variables, spelled in pieces (no firm name is a word here).
const ALLOWLISTED_DB = ["koz", "man", "db"].join("");
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
const LISTEN_MARK = "API running on http";
const TRIGGER_SKIPPED_RE = /^\[monthly-engagements\] startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED/;
const TRIGGER_ANY_RE = /^\[monthly-engagements\] startup trigger/;
const BAD_BOOT_RE = /store=unavailable|ABORTED/;
const BOUND_RE = /^\[loopback\] listen bound to (\S+):(\d+) \(asked: (.+)\)$/;
const READ_METHODS = new Set(["read", "search_read", "search", "search_count", "fields_get", "name_get", "name_search",
  "read_group", "check_access_rights", "context_get", "web_read", "web_search_read", "search_fetch"]);
const WIN = process.platform === "win32";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const positive = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const secs = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(2)} s` : "-");
class CouldNotRun extends Error {}

// ── output: every printed line (and every text file this run writes) is redacted ────────────────────────
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let REDACTIONS = [];
function addRedaction(value, label) {
  const v = String(value ?? "").trim();
  if (v.length >= 3 && !REDACTIONS.some(([x]) => x.toLowerCase() === v.toLowerCase())) REDACTIONS.push([v, label]);
  REDACTIONS.sort((x, y) => y[0].length - x[0].length);
}
// A value is replaced where it stands as a whole (not inside a longer word), so a short client name cannot garble the
// report's own words.
function redact(text) {
  let t = String(text);
  for (const [v, label] of REDACTIONS) t = t.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRe(v)}(?![A-Za-z0-9])`, "gi"), label);
  t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>");
  t = t.replace(/[A-Za-z]:(?:\\\\|\\|\/)+Users(?:\\\\|\\|\/)+[^\\/\s"'`,;)]+/gi, "<home>");
  t = t.replace(/\/home\/[^/\s"'`,;)]+/g, "<home>");
  return t;
}
// A line printed as it is, never redacted: only the delete command, whose path deleteLines() proves redacts to itself
// (redacting it would turn the path into one that does not exist, or break the command's own words, e.g. a client
// named "Test" in Test-Path).
class Verbatim { constructor(text) { this.text = String(text); } }
const lineOf = (s) => (s instanceof Verbatim ? s.text : redact(s));
const LOG = [];
const out = (s = "") => { const line = lineOf(s); LOG.push(line); console.log(line); };
const counts = { PASS: 0, FAIL: 0 };
const failedRows = [];
function grade(ok, label, detail) {
  counts[ok ? "PASS" : "FAIL"] += 1;
  if (!ok) failedRows.push(label);
  out(`${ok ? "PASS" : "FAIL"}  ${label}${detail !== undefined && detail !== "" ? `  [${detail}]` : ""}`);
  return ok;
}
const info = (label, detail) => out(`INFO  ${label}${detail !== undefined && detail !== "" ? `: ${detail}` : ""}`);
const section = (title) => { out(""); out(`== ${title}`); };
const writeText = (file, text) => fs.writeFileSync(file, redact(text).replace(/\r?\n?$/, "\n"), { flag: "wx" });
// Lines made safe one by one (lineOf: redacted, or a Verbatim delete line as it is).
const writeLines = (file, lines) => fs.writeFileSync(file, `${lines.map(lineOf).join("\n")}\n`, { flag: "wx" });
// The log: its lines went through lineOf once already (in out()), so they are written as they are.
const writeLog = (file) => fs.writeFileSync(file, `${LOG.join("\n")}\n`, { flag: "wx" });

// ── arguments and paths ─────────────────────────────────────────────────────────────────────────────────
const USAGE = "usage: node tools/crm-clean-start-rehearse.mjs --live-copy <dir> --out <new run dir> [--app <tree>] [--phases engagements,deals,retire,clients] [--odoo-active-projects <project id,...>]";
function parseArgs(argv) {
  const known = ["--live-copy", "--out", "--app", "--phases", "--odoo-active-projects"];
  const a = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (!known.includes(k)) throw new CouldNotRun(`unknown argument ${JSON.stringify(k)}\n${USAGE}`);
    if (i + 1 >= argv.length) throw new CouldNotRun(`${k} needs a value\n${USAGE}`);
    if (a[k] !== undefined) throw new CouldNotRun(`${k} is given twice`);
    a[k] = argv[++i];
  }
  for (const k of ["--live-copy", "--out"]) if (!a[k]) throw new CouldNotRun(`${k} is required\n${USAGE}`);
  const phases = a["--phases"] ? a["--phases"].split(",").map((s) => s.trim()).filter(Boolean) : [...PHASES];
  for (const p of phases) if (!PHASES.includes(p)) throw new CouldNotRun(`unknown phase ${JSON.stringify(p)} (phases: ${PHASES.join(", ")})`);
  if (!phases.length || new Set(phases).size !== phases.length) throw new CouldNotRun("--phases names no phase, or a phase twice");
  const active = a["--odoo-active-projects"] ? a["--odoo-active-projects"].split(",").map((s) => s.trim()).filter(Boolean).map(Number) : [];
  if (active.some((n) => !positive(n))) throw new CouldNotRun("--odoo-active-projects takes Odoo project ids, comma-separated");
  return { live: path.resolve(a["--live-copy"]), out: path.resolve(a["--out"]), app: path.resolve(a["--app"] || REPO),
    phases: PHASES.filter((p) => phases.includes(p)), activeProjects: new Set(active) };
}
const inside = (dir, p) => { const rel = path.relative(path.resolve(dir), path.resolve(p)); return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel)); };
// The path as the file system resolves it: the nearest existing folder's real path (a junction or a link followed),
// then the rest of the path as given.
function realish(p) {
  let cur = path.resolve(p); const rest = [];
  while (!fs.existsSync(cur)) { const parent = path.dirname(cur); if (parent === cur) break; rest.unshift(path.basename(cur)); cur = parent; }
  let real = cur;
  try { real = fs.realpathSync.native(cur); } catch { /* as given */ }
  return path.join(real, ...rest);
}
function syncedWhy(p) {
  const abs = path.resolve(p); const real = realish(abs);
  if (/onedrive/i.test(abs) || /onedrive/i.test(real)) return "its path contains \"OneDrive\"";
  for (const k of ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]) {
    const root = process.env[k];
    if (root && (inside(root, abs) || inside(root, real))) return `it lies inside ${k}`;
  }
  return null;
}

// ── this user only ──────────────────────────────────────────────────────────────────────────────────────
const USER = (() => { try { return WIN ? (process.env.USERNAME || os.userInfo().username) : os.userInfo().username; } catch { return process.env.USERNAME || ""; } })();
function makeUserOnly(dir) {
  if (WIN) {
    if (!USER) throw new CouldNotRun("the user name is unknown (USERNAME is empty): cannot make the run folder this user only");
    const r = spawnSync("icacls", [dir, "/inheritance:r", "/grant:r", `${USER}:(OI)(CI)F`], { encoding: "utf8", windowsHide: true, timeout: 30000 });
    if (r.status !== 0) throw new CouldNotRun(`icacls could not make a folder this user only (exit ${r.status})`);
  } else fs.chmodSync(dir, 0o700);
}
// { ok, word }: exactly one entry, this user, (OI)(CI) and full control (inherited or not); on POSIX mode 700 and
// owned by this user. The entries are never printed as icacls gives them (they name the user).
function aclState(dir) {
  if (!WIN) {
    const st = fs.statSync(dir);
    const ok = (st.mode & 0o077) === 0 && (typeof process.getuid !== "function" || st.uid === process.getuid());
    return { ok, word: `mode ${(st.mode & 0o777).toString(8)}${ok ? ", this user only" : ""}` };
  }
  const r = spawnSync("icacls", [dir], { encoding: "utf8", windowsHide: true, timeout: 30000 });
  if (r.status !== 0) return { ok: false, word: `icacls could not read it (exit ${r.status})` };
  const lines = String(r.stdout || "").split(/\r?\n/);
  if (!lines[0] || !lines[0].toLowerCase().startsWith(dir.toLowerCase())) return { ok: false, word: "icacls printed it in a form this tool does not read" };
  const aces = [lines[0].slice(dir.length).trim()];
  for (const l of lines.slice(1)) { if (!l.trim() || !/^\s/.test(l)) break; aces.push(l.trim()); }
  const parsed = aces.filter(Boolean).map((ace) => { const i = ace.indexOf(":("); return { who: i > 0 ? ace.slice(0, i) : ace, perms: i > 0 ? ace.slice(i + 1) : "" }; });
  const me = (who) => who.toLowerCase() === USER.toLowerCase() || who.toLowerCase().endsWith(`\\${USER.toLowerCase()}`);
  const ok = parsed.length === 1 && me(parsed[0].who) && ["(OI)", "(CI)", "(F)"].every((f) => parsed[0].perms.includes(f));
  // Another principal is printed only when it is a built-in group or service, never an account's name.
  const wellKnown = (who) => /^(BUILTIN|NT AUTHORITY|NT SERVICE|APPLICATION PACKAGE AUTHORITY)\\/i.test(who) || /^(Everyone|CREATOR OWNER|CREATOR GROUP)$/i.test(who);
  const word = parsed.map((p) => `${me(p.who) ? "this user" : wellKnown(p.who) ? p.who : "another account"}:${p.perms}`).join(", ");
  return { ok, word: `${parsed.length} entr${parsed.length === 1 ? "y" : "ies"}: ${word}` };
}
function mkUserOnlyDir(dir, label) {
  fs.mkdirSync(dir);
  makeUserOnly(dir);
  const acl = aclState(dir);
  grade(acl.ok, `${label} is created this user only`, acl.word);
  if (!acl.ok) throw new CouldNotRun(`${label} is not this user only; nothing with live data goes into it`);
}

// ── files ───────────────────────────────────────────────────────────────────────────────────────────────
// Every entry under root: files (sha256, size, mtime), folders, links (their target, not followed), anything else.
function manifest(root) {
  const m = new Map();
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of entries) {
      const p = path.join(dir, d.name);
      const rel = path.relative(root, p).split(path.sep).join("/");
      if (d.isSymbolicLink()) m.set(rel, { type: "link", sha: `link:${fs.readlinkSync(p)}`, size: null, mtimeMs: fs.lstatSync(p).mtimeMs });
      else if (d.isDirectory()) { m.set(`${rel}/`, { type: "dir", sha: null, size: null, mtimeMs: null }); walk(p); }
      else if (d.isFile()) { const st = fs.statSync(p); m.set(rel, { type: "file", sha: sha256(fs.readFileSync(p)), size: st.size, mtimeMs: st.mtimeMs }); }
      else m.set(rel, { type: "other", sha: null, size: null, mtimeMs: null });
    }
  };
  walk(root);
  return m;
}
const shaFileText = (m) => [...m].filter(([, v]) => v.type === "file").map(([k, v]) => `${v.sha}  ${k}\n`).join("");
const fileCount = (m) => [...m.values()].filter((v) => v.type === "file").length;
const dotCount = (m) => [...m].filter(([k, v]) => v.type === "file" && k.split("/").some((seg) => seg.startsWith("."))).length;
function manifestDiff(a, b, { mtime = false } = {}) {
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
  return keys.filter((k) => {
    const x = a.get(k); const y = b.get(k);
    if (!x || !y) return true;
    return x.type !== y.type || x.sha !== y.sha || x.size !== y.size || (mtime && x.mtimeMs !== y.mtimeMs);
  });
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return undefined; } };
const listIn = (dir, name) => { const v = readJson(path.join(dir, name)); return Array.isArray(v) ? v : []; };

// ── the app's password hashing (as the matrix does). A tree from before 1811 holds hashPassword in server/index.js,
// taken whole as before; a later tree hashes only through server/account-password.mjs's setAccountPassword() (the
// one password setter, behind the password rule), which is imported and used as it ships. ──
async function appHashPassword(app) {
  const text = fs.readFileSync(path.join(app, "server", "index.js"), "utf8");
  const src = /^function hashPassword\(password\) \{\r?\n[\s\S]*?\r?\n\}\r?$/m.exec(text)?.[0];
  if (src) return new Function("crypto", `${src}\nreturn hashPassword;`)(crypto);
  const setter = path.join(app, "server", "account-password.mjs");
  if (!fs.existsSync(setter)) throw new CouldNotRun("the app tree holds neither hashPassword in server/index.js nor server/account-password.mjs");
  const { setAccountPassword } = await import(pathToFileURL(setter).href);
  return (password) => {
    const holder = {};
    const refused = setAccountPassword(holder, password, password);
    if (refused) throw new CouldNotRun(`the app's password rule refused a password this tool made: ${refused}`);
    return holder.passwordHash;
  };
}
// The scrub: every password hash but #1's becomes the hash of a random secret nobody keeps; #1's is this run's random
// password; every token field is nulled; nothing else changes (proved here: the lists are equal with those fields masked).
function scrubAccounts(file, adminPassword, hashPassword) {
  const text = fs.readFileSync(file, "utf8");
  const before = JSON.parse(text);
  if (!Array.isArray(before)) throw new CouldNotRun("accounts.json does not hold a list");
  const admin = before.find((a) => isObj(a) && Number(a.id) === 1);
  if (!admin) throw new CouldNotRun("accounts.json holds no account #1");
  if (admin.status !== "active") throw new CouldNotRun("account #1 is not active");
  if (typeof admin.passwordHash !== "string" || !admin.passwordHash) throw new CouldNotRun("account #1 has no password to replace");
  let unusable = 0; let tokens = 0;
  const after = before.map((a) => {
    if (!isObj(a)) return a;
    const b = { ...a };
    if (Number(a.id) === 1) b.passwordHash = hashPassword(adminPassword);
    // The random secret meets the password rule (1811), so a tree whose one setter applies the rule hashes it too.
    else if (typeof a.passwordHash === "string" && a.passwordHash) { b.passwordHash = hashPassword(`Unusable-${crypto.randomBytes(32).toString("hex")}!`); unusable += 1; }
    for (const k of Object.keys(b)) if (isTokenKey(k) && b[k] !== null) { b[k] = null; tokens += 1; }
    return b;
  });
  const mask = (list) => JSON.stringify(list.map((a) => (isObj(a)
    ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, k === "passwordHash" || isTokenKey(k) ? null : v])) : a)));
  const onlyThose = after.length === before.length && mask(after) === mask(before);
  if (!onlyThose) throw new CouldNotRun("the scrub would change more than the password hashes and the token fields");
  const nl = text.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(file, JSON.stringify(after, null, 2) + nl);
  return { accounts: before.length, unusable, tokens, onlyThose };
}
// The mail settings (server/index.js: EMAIL_CONFIG_PATH is DATA_DIR/email-config.json, merged over blank defaults at
// the boot; sendInviteEmail and sendPasswordResetEmail send nothing while host or user is empty). Every SMTP field
// that is set is blanked; nothing else changes (proved: the objects are equal with those fields masked). No file, or
// JSON null: the server uses its blank defaults, and there is nothing to blank.
const SMTP_FIELDS = Object.freeze(["host", "user", "pass"]);
const smtpSet = (cfg) => (isObj(cfg) ? SMTP_FIELDS.filter((k) => cfg[k] !== undefined && cfg[k] !== null && cfg[k] !== "") : []);
function readEmailConfig(dir) {
  const file = path.join(dir, "email-config.json");
  if (!fs.existsSync(file)) return { present: false, cfg: null };
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new CouldNotRun("email-config.json is not JSON: this tool cannot blank its SMTP settings, so it does not copy it"); }
  if (cfg !== null && !isObj(cfg)) throw new CouldNotRun("email-config.json holds neither an object nor null: this tool cannot blank its SMTP settings");
  return { present: true, cfg };
}
function scrubEmailConfig(dir) {
  const file = path.join(dir, "email-config.json");
  const { present, cfg } = readEmailConfig(dir);
  const set = smtpSet(cfg);
  if (!set.length) return { present, blanked: [], changed: false, onlyThose: true };
  const text = fs.readFileSync(file, "utf8");
  const after = { ...cfg };
  for (const k of set) after[k] = "";
  const mask = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, SMTP_FIELDS.includes(k) ? null : v])));
  const onlyThose = mask(after) === mask(cfg);
  if (!onlyThose) throw new CouldNotRun("the SMTP scrub would change more than the host, the user and the password");
  fs.writeFileSync(file, JSON.stringify(after, null, 2) + (text.endsWith("\n") ? "\n" : ""));
  return { present, blanked: set, changed: true, onlyThose };
}
// Every entry under root that is not a folder or a regular file (a link, a junction, a socket...), as root-relative
// paths. A link in the live copy would be copied as a link, and the scrub and the server would write through it.
function oddEntries(root) {
  const odd = [];
  const walk = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      const rel = path.relative(root, p).split(path.sep).join("/");
      if (d.isSymbolicLink()) odd.push(`${rel} (a link or junction)`);
      else if (d.isDirectory()) walk(p);
      else if (!d.isFile()) odd.push(`${rel} (not a regular file)`);
    }
  };
  walk(root);
  return odd;
}

// ── the loopback Odoo mock: every call recorded; every method that is not a read refused and counted ────────
const MOCK_BASE = "/crm-clean-start-rehearse";
const mock = { phase: "setup", calls: [], plannedProjects: new Set(), activeProjects: new Set() };
const idsOf = (args) => (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number).filter(Number.isSafeInteger);
const rpcError = (message) => ({ error: { code: 200, message: "Odoo Server Error", data: { name: "rehearse.mock", message } } });
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => { raw += d; });
  req.on("end", () => {
    const entry = { n: mock.calls.length + 1, phase: mock.phase, path: String(req.url || ""), service: null, method: null,
      model: null, call: null, ids: null, fields: null, activeTest: null, answer: null, write: false, unexpected: false };
    let payload; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const p = body.params || {};
      if (entry.path === `${MOCK_BASE}/web/session/authenticate`) {
        entry.service = "web"; entry.method = "session.authenticate";
        payload = { result: { uid: 2, username: "rehearse-stand-in" } };
      } else if (entry.path === `${MOCK_BASE}/jsonrpc`) {
        entry.service = p.service ?? null; entry.method = p.method ?? null;
        if (p.service === "common" && p.method === "version") payload = { result: { server_version: "19.0", server_version_info: [19, 0, 0, "final", 0, ""], protocol_version: 1 } };
        else if (p.service === "common" && (p.method === "authenticate" || p.method === "login")) payload = { result: 2 };
        else if (p.service === "object" && p.method === "execute_kw") {
          const [, , , model, method, args = [], kwargs = {}] = Array.isArray(p.args) ? p.args : [];
          entry.model = model ?? null; entry.call = method ?? null;
          if (!READ_METHODS.has(method)) { entry.write = true; payload = rpcError(`rehearse mock: ${model}.${method} refused (reads only)`); }
          else if (method === "fields_get" || method === "context_get") payload = { result: {} };
          else if (method === "search_count") payload = { result: 0 };
          else if (method === "check_access_rights") payload = { result: true };
          else if (model === "project.project" && method === "read") {
            const ids = idsOf(args);
            const fields = Array.isArray(kwargs?.fields) ? kwargs.fields : Array.isArray(args?.[1]) ? args[1] : ["id", "active"];
            entry.ids = ids; entry.fields = fields; entry.activeTest = kwargs?.context?.active_test ?? null;
            const rows = ids.filter((x) => mock.plannedProjects.has(x) || mock.activeProjects.has(x))
              .map((x) => ({ id: x, active: mock.activeProjects.has(x) }));
            entry.answer = ids.map((x) => { const r = rows.find((y) => y.id === x); return `#${x} ${r ? (r.active ? "active" : "archived") : "not found"}`; });
            payload = { result: rows.map((r) => Object.fromEntries(fields.map((f) => [f, f in r ? r[f] : false]))) };
          } else payload = { result: [] };
        } else { entry.unexpected = true; entry.write = p.service === "object"; payload = rpcError("rehearse mock: unexpected call"); }
      } else { entry.unexpected = true; payload = rpcError("rehearse mock: unexpected path"); }
    } catch { entry.unexpected = true; payload = rpcError("rehearse mock: unparsed request"); }
    mock.calls.push(entry);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
let mockUp = false;
const callWord = (c) => (c.model ? `${c.model}.${c.call}` : `${c.service ?? "?"}.${c.method ?? "?"}`) + (c.unexpected ? " (unexpected)" : "");
const tally = (calls) => { const m = new Map(); for (const c of calls) m.set(callWord(c), (m.get(callWord(c)) || 0) + 1); return [...m].map(([k, n]) => `${k} x${n}`).join(", ") || "none"; };
const writesOf = (calls) => calls.filter((c) => c.write || c.unexpected);
const readWord = (c) => `project.project.read ${J(c.ids)} fields=${J(c.fields)} active_test=${J(c.activeTest)} -> ${c.answer.join(", ")}`;

// ── HTTP and ports ──────────────────────────────────────────────────────────────────────────────────────
function httpReq(port, method, url, { cookie, body, headers: extra = {}, timeoutMs = 60000 } = {}) {
  return new Promise((resolve) => {
    const headers = { ...extra, "X-Forwarded-Proto": "https" };
    if (cookie) headers.Cookie = cookie;
    let text = body;
    if (body !== undefined && body !== null && typeof body !== "string") text = JSON.stringify(body);
    if (text !== undefined && text !== null) { headers["Content-Type"] = headers["Content-Type"] || "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const t = Buffer.concat(chunks).toString("utf8"); let json = null; try { json = JSON.parse(t); } catch { json = null; } resolve({ status: res.statusCode, headers: res.headers, text: t, json }); });
      res.on("error", (e) => resolve({ status: 0, headers: {}, text: String(e?.message || e), json: null }));
    });
    req.on("error", (e) => resolve({ status: 0, headers: {}, text: String(e?.message || e), json: null }));
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (text !== undefined && text !== null) req.write(text);
    req.end();
  });
}
const tryBind = (port, host) => new Promise((resolve) => {
  const s = net.createServer();
  s.once("error", (e) => resolve(["EADDRINUSE", "EACCES"].includes(e?.code) ? "taken" : "n/a"));
  s.listen({ port, host }, () => s.close(() => resolve("free")));
});
async function portFree(port) { for (const host of ["127.0.0.1", "0.0.0.0", "::"]) if ((await tryBind(port, host)) === "taken") return false; return true; }

// ── run state ───────────────────────────────────────────────────────────────────────────────────────────
let A = null; let OUT = ""; let WORK = ""; let DATA = ""; let BEFORE = ""; let SESSIONS = ""; let AFTER = ""; let TOOL = ""; let PRELOAD = "";
let LIVE_BEFORE = null;   // step 1's manifest of the live copy (sha, size and mtime of every entry)
let LIVE_ACL_FAILS = 0;   // the live copy's ACL row, which is reported but does not stop the run
const gateFails = () => counts.FAIL - LIVE_ACL_FAILS;
let outMade = false; let interrupted = null; let server = null;
const children = [];
const alive = (p) => Boolean(p) && p.exitCode === null && p.signalCode === null;
const T = []; // timings: [label, ms]
const R = { planSha: null, planCounts: null, steps: [], stops: [], phases: [], checks: [], finalCheck: null, views: [], rowStops: [],
  notes: [], liveFiles: null, liveDots: null, liveSame: null, portsFree: null, startedAt: new Date(), tree: null, pins: [], notRun: [] };

function baseEnv() {
  const e = {};
  for (const k of ["PATH", "Path", "SystemRoot", "windir", "PATHEXT", "ComSpec"]) if (process.env[k] !== undefined) e[k] = process.env[k];
  // Before out/work exists (the plan), the tool runs get the run folder itself as their temp and home.
  const tmp = WORK ? path.join(WORK, "tmp") : OUT; const home = WORK ? path.join(WORK, "home") : OUT;
  return { ...e, TEMP: tmp, TMP: tmp, TMPDIR: tmp, HOME: home, USERPROFILE: home };
}
function tool(args) {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: A.app, encoding: "utf8", env: baseEnv(), timeout: 300000, windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", ms: performance.now() - t0 };
}

// ── the server ──────────────────────────────────────────────────────────────────────────────────────────
let SESSION_SECRET = ""; let ADMIN_PW = ""; let STAND_IN_KEY = ""; let DOTENV = "";
function serverEnv(port) {
  return { ...baseEnv(), NODE_ENV: "production", TZ: "Etc/UTC", DOTENV_CONFIG_PATH: DOTENV,
    DATA_DIR: DATA, SESSION_DIR: SESSIONS, PORT: String(port), API_PORT: String(port), SESSION_SECRET,
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}${MOCK_BASE}`), ODOO_DB: ALLOWLISTED_DB,
    ODOO_USERNAME: "rehearse-stand-in", ODOO_API_KEY: STAND_IN_KEY,
    ...PAIR_ENV, CRM_ROLLOUT: "all", CRM_HANDOVER_ODOO_WRITES: "on", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    APP_BASE_URL: `http://127.0.0.1:${port}`, AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "rehearse-stand-in", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
}
async function boot(port) {
  if (interrupted) throw new CouldNotRun(`interrupted (${interrupted})`);
  if (!(await portFree(port))) throw new CouldNotRun(`port ${port} is taken (on 127.0.0.1 or every interface); this tool uses ${PORT_LIST.join(", ")} only`);
  if (interrupted) throw new CouldNotRun(`interrupted (${interrupted})`);
  const t0 = performance.now();
  const proc = spawn(process.execPath, ["--import", pathToFileURL(PRELOAD).href, "server/index.js"], { cwd: A.app, env: serverEnv(port), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  children.push(proc);
  const h = { port, proc, lines: [], binds: [], badBind: false, buf: { out: "", err: "" }, exited: false, code: null, listenMs: null, triggerMs: null, t0 };
  const feed = (stream) => (d) => {
    h.buf[stream] += d; let i;
    while ((i = h.buf[stream].indexOf("\n")) >= 0) {
      const text = h.buf[stream].slice(0, i).replace(/\r$/, ""); h.buf[stream] = h.buf[stream].slice(i + 1);
      h.lines.push(text);
      const b = BOUND_RE.exec(text);
      if (b) { h.binds.push({ address: b[1], port: Number(b[2]), asked: b[3] }); if (b[1] !== "127.0.0.1") { h.badBind = true; try { proc.kill(); } catch { /* gone */ } } }
      if (h.listenMs === null && text.includes(LISTEN_MARK)) h.listenMs = performance.now() - t0;
      if (h.triggerMs === null && TRIGGER_ANY_RE.test(text)) h.triggerMs = performance.now() - t0;
    }
  };
  proc.stdout.setEncoding("utf8"); proc.stderr.setEncoding("utf8");
  proc.stdout.on("data", feed("out")); proc.stderr.on("data", feed("err"));
  proc.on("exit", (code, signal) => { h.exited = true; h.code = code; h.signal = signal; });
  server = h;
  for (let t = 0; t < 60000 && h.listenMs === null && !h.exited && !h.badBind; t += 50) await sleep(50);
  const tail = () => h.lines.slice(-15).map((l) => `    | ${l.slice(0, 200)}`).join("\n");
  const bindWord = h.binds.map((b) => `${b.address}:${b.port} (asked: ${b.asked})`).join("; ") || "no [loopback] line: the preload did not run";
  const bindOk = !h.badBind && h.binds.length === 1 && h.binds[0].address === "127.0.0.1" && h.binds[0].port === port;
  grade(bindOk, `the server's one listen is bound to 127.0.0.1:${port} (its [loopback] line), graded before any request`, bindWord);
  if (!bindOk || h.listenMs === null || h.exited) { try { proc.kill(); } catch { /* gone */ } throw new CouldNotRun(`the server did not come up bound to 127.0.0.1:${port}${h.exited ? ` (exit ${h.code})` : ""}\n${tail()}`); }
  info("the server is listening", `${secs(h.listenMs)} after the spawn`);
  // The startup trigger comes 5 s after the listen: wait for it (up to 15 s), so the snapshot below is taken after it.
  for (let t = 0; t < 15000 && h.triggerMs === null && !h.exited; t += 100) await sleep(100);
  const trig = h.lines.find((l) => TRIGGER_ANY_RE.test(l)) || null;
  grade(Boolean(trig) && TRIGGER_SKIPPED_RE.test(trig), "the monthly startup trigger is skipped (AUTO_MONTHLY_ENGAGEMENTS_DISABLED), as live after the switch-over", trig ? trig.slice(0, 160) : "no startup-trigger line within 15 s");
  const store = h.lines.find((l) => l.includes("[crm] store=")) || null;
  const bad = h.lines.filter((l) => BAD_BOOT_RE.test(l));
  grade(Boolean(store) && store.includes("[crm] store=ready") && bad.length === 0, "the boot journal: [crm] store=ready, and no store=unavailable and no ABORTED line",
    `${store ? store.slice(store.indexOf("[crm]")).trim() : "no [crm] store= line"}${bad.length ? `; ${bad.length} bad line(s): ${bad.map((l) => l.slice(0, 120)).join(" | ")}` : ""}`);
  for (const l of h.lines.filter((x) => /^\[crm\] (rollout|handover Odoo writes)/.test(x))) info("boot", l.slice(0, 200));
  // The server answering is this run's: no session is 401, and this run's random password signs #1 in.
  const email = String(listIn(DATA, "accounts.json").find((a) => isObj(a) && Number(a.id) === 1)?.email || "");
  addRedaction(email, "<email #1>");
  const anon = await httpReq(port, "GET", "/integrations/odoo/me");
  const si = await httpReq(port, "POST", "/integrations/odoo/signin", { body: { email, password: ADMIN_PW } });
  const cookie = ([].concat(si.headers?.["set-cookie"] || [])[0] || "").split(";")[0] || null;
  const me = cookie ? await httpReq(port, "GET", "/integrations/odoo/me", { cookie }) : null;
  const who = me?.status === 200 ? me.json?.account?.id : null;
  grade(anon.status === 401 && who === 1 && me?.json?.account?.roleKey === "admin",
    "the server is this run's: anonymous /me 401; this run's random password signs #1 in, roleKey admin (secure cookie over X-Forwarded-Proto https)",
    `anonymous ${anon.status}; sign-in ${si.status}${cookie ? "" : " (no cookie)"}; /me ${me?.status ?? "-"} id ${who ?? "-"} roleKey ${me?.json?.account?.roleKey ?? "-"}`);
  if (who !== 1) throw new CouldNotRun(`account #1 could not sign in\n${tail()}`);
  h.cookie = cookie;
  // The mail settings the server loaded (its own answer, as #1): no host, no user, no password, so nothing it does in
  // this run can send mail. Only those three facts are printed.
  const ec = await httpReq(port, "GET", "/integrations/odoo/email-config", { cookie });
  const cfg = ec.json?.config || {};
  const noMail = ec.status === 200 && cfg.host === "" && cfg.user === "" && cfg.hasPassword === false;
  grade(noMail, "the server has no working mail settings: its email-config answer (as #1) shows no SMTP host, no user and no password",
    `${ec.status}; host ${cfg.host === "" ? "empty" : cfg.host === undefined ? "-" : "SET"}, user ${cfg.user === "" ? "empty" : cfg.user === undefined ? "-" : "SET"}, password ${cfg.hasPassword === false ? "none" : cfg.hasPassword === true ? "SET" : "-"}`);
  if (!noMail) throw new CouldNotRun("the server loaded working mail settings; no phase is run");
  return h;
}
async function stopServer(h) {
  if (!h || h.exited) return 0;
  const t = performance.now();
  h.proc.kill();
  for (let i = 0; i < 200 && !h.exited; i += 1) await sleep(25);
  if (!h.exited) throw new CouldNotRun("the server did not exit");
  return performance.now() - t;
}

// ── the console script, run by Node in a vm, and the shim ───────────────────────────────────────────────
async function runScript(text, fetchImpl) {
  const logs = [];
  const say = (...a) => logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  const ctx = vm.createContext({ __crmFetch: fetchImpl, console: { log: say, error: say, warn: say, info: say }, crypto: globalThis.crypto, TextEncoder });
  let result = null; let error = null;
  try { result = await vm.runInContext(text, ctx, { filename: "crm-clean-start-console.js" }); } catch (e) { error = String(e?.stack || e); }
  return { logs, result: result === undefined ? null : JSON.parse(JSON.stringify(result)), error };
}
const snapStores = () => ({ notes: listIn(DATA, "notifications.json"), audit: listIn(DATA, "audit-log.json") });
function gained(before, after) {
  const withIds = before.every((x) => x && x.id !== undefined) && after.every((x) => x && x.id !== undefined);
  if (!withIds) return after.slice(before.length);
  const old = new Set(before.map((x) => J(x.id)));
  return after.filter((x) => !old.has(J(x.id)));
}
// The server as a browser would see it: the base URL, the session cookie and X-Forwarded-Proto https added. Every
// request recorded; around every write, what notifications.json and audit-log.json gained, and the Odoo calls.
function shim(h, recorder) {
  return async (url, init = {}) => {
    if (interrupted) throw new Error(`interrupted (${interrupted})`);
    const method = String(init.method || "GET").toUpperCase();
    const snap = method === "GET" ? null : snapStores();
    const m0 = mock.calls.length; const t0 = performance.now();
    const r = await httpReq(h.port, method, url, { cookie: h.cookie, body: init.body, headers: { ...(init.headers || {}) } });
    const entry = { method, url, body: init.body === undefined ? null : init.body, credentials: init.credentials ?? null, status: r.status, code: r.json?.code ?? null, ms: performance.now() - t0 };
    if (snap) {
      const after = snapStores();
      entry.notifications = gained(snap.notes, after.notes).map((n) => ({ type: n?.type ?? null, audience: n?.audience ?? null, targetAccountId: n?.targetAccountId ?? null, closingManagerAccountId: n?.closingManagerAccountId ?? null }));
      entry.audit = gained(snap.audit, after.audit).map((a) => String(a?.message ?? ""));
      entry.odoo = mock.calls.slice(m0);
    }
    recorder.push(entry);
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => r.text };
  };
}
const logLine = (logs, prefix) => logs.find((l) => l.startsWith(prefix)) || null;
const undoListFrom = (logs) => { const i = logs.findIndex((l) => l.startsWith("UNDO LIST")); try { return i >= 0 ? JSON.parse(logs[i + 1]) : null; } catch { return null; } };
const actionKey = (s) => (s.action === "lost" && s.phase === "engagements" ? "lost (cancels a provisional engagement)" : s.action === "archive" ? "client PATCH {archived, excludeFromFigures}" : s.action);

// What the plan says to expect for each retire row (its summary's "expect:" lines, the tool's own words), under the
// mock's answers: "200" (retired) or "409 <code>" (a row stop). null: the plan names no expectation for the row.
function predictRetire(planText, rowId) {
  const line = planText.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith(`delivery row #${rowId}: `));
  if (!line) return null;
  const p = /retires only if Odoo project #(\d+) is archived or missing/.exec(line);
  if (p) {
    const pid = Number(p[1]);
    if (mock.activeProjects.has(pid)) return "409 ROW_NOT_STALE";
    return mock.plannedProjects.has(pid) ? "200" : null;
  }
  const c = /expect 409 ([A-Z_]+)/.exec(line);
  return c ? `409 ${c[1]}` : null;
}

// ── main ────────────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  A = parseArgs(process.argv.slice(2));
  addRedaction(os.homedir(), "<home>"); addRedaction(os.homedir().split(path.sep).join("/"), "<home>");
  addRedaction(USER, "<user>");
  try { addRedaction(os.userInfo().username, "<user>"); } catch { /* none */ }
  const tStart = performance.now();
  out(`crm-clean-start-rehearse: started ${R.startedAt.toISOString()} UTC; node ${process.version}`);

  // ══ 1 · refusals (all of them before anything is created), the run folder, the live copy's hashes ═════════
  section("1 the run folder and the live copy (read only)");
  let liveStat = null;
  try { liveStat = fs.lstatSync(A.live); } catch { /* none */ }
  if (liveStat?.isSymbolicLink()) throw new CouldNotRun("--live-copy is a link or a junction: give the real folder (the temp copy would be a link to it, and the scrub would write into it)");
  if (!liveStat?.isDirectory()) throw new CouldNotRun("--live-copy is not a folder");
  for (const f of ["accounts.json", ...STORE_FILES.filter((x) => x === "crm-records.json" || x === "engagements.json")]) {
    if (!fs.existsSync(path.join(A.live, f))) throw new CouldNotRun(`--live-copy holds no ${f}`);
  }
  const odd = oddEntries(A.live);
  if (odd.length) {
    throw new CouldNotRun(`--live-copy holds ${odd.length} entr${odd.length === 1 ? "y" : "ies"} that ${odd.length === 1 ? "is" : "are"} neither a folder nor a regular file: ${odd.slice(0, 10).join(", ")}${odd.length > 10 ? ", ..." : ""}. `
      + "The temp copy would keep a link as a link, and the scrub and the server would write through it. Copy the stores again as plain files");
  }
  if (fs.existsSync(A.out)) throw new CouldNotRun("--out exists already; give each run a new folder");
  for (const [flag, p] of [["--out", A.out], ["--live-copy", A.live]]) { const why = syncedWhy(p); if (why) throw new CouldNotRun(`${flag} is refused: ${why}. Live data never goes into a synced folder`); }
  if (inside(A.live, A.out) || inside(A.out, A.live)) throw new CouldNotRun("--out and --live-copy must not lie inside each other");
  for (const tree of [...new Set([A.app, REPO])]) {
    if (inside(tree, A.out)) throw new CouldNotRun("--out lies inside a git tree (the app tree or this repository); live data never goes there");
    if (inside(tree, A.live)) throw new CouldNotRun("--live-copy lies inside a git tree (the app tree or this repository); keep live data out of it");
  }
  TOOL = path.join(A.app, "tools", "live", "crm-clean-start.mjs");
  PRELOAD = path.join(A.app, "tools", "live", "preload-loopback.mjs");
  for (const f of [TOOL, PRELOAD, path.join(A.app, "server", "index.js")]) if (!fs.existsSync(f)) throw new CouldNotRun(`--app holds no ${path.relative(A.app, f).split(path.sep).join("/")}`);
  if (fs.existsSync(path.join(A.app, ".env"))) throw new CouldNotRun("--app's root holds a .env; its server would load it. Move it, then run again");
  if (!fs.existsSync(path.join(A.app, "node_modules"))) throw new CouldNotRun("--app has no node_modules (npm ci there first)");
  const now = new Date(); const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (minute >= 8 * 60 + 30 && minute < 9 * 60 + 30) throw new CouldNotRun("it is between 08:30 and 09:30 UTC: the server's 09:00 scan could fire during the run (and add notifications). Run it later");
  for (const port of PORT_LIST) if (!(await portFree(port))) throw new CouldNotRun(`port ${port} is taken (on 127.0.0.1 or every interface); this tool uses ${PORT_LIST.join(", ")} only. A run killed hard can leave its server there: see "IF THE RUN IS KILLED HARD" at the top of this file`);
  // What is redacted, read from the live copy BEFORE the two paths are judged (a path that redacts is refused below).
  // Every account's name and email is redacted, except the bare role word "Administrator" or "Admin" (not a person's
  // name; redacting it would garble the scripts' own "signed in as the Administrator (#1)").
  for (const a of listIn(A.live, "accounts.json")) {
    if (!isObj(a)) continue;
    const name = String(a.name ?? "").trim();
    if (!/^(administrator|admin)$/i.test(name)) addRedaction(name, `<name #${a.id}>`);
    addRedaction(a.email, `<email #${a.id}>`);
  }
  for (const r of listIn(A.live, "crm-records.json")) {
    if (!isObj(r)) continue;
    for (const [k, v] of Object.entries(r)) if (typeof v === "string" && /name$/i.test(k) && k !== "nameKey") addRedaction(v, `<${r.kind} #${r.id}>`);
  }
  for (const r of listIn(A.live, "engagements.json")) if (isObj(r)) addRedaction(r.clientName, `<row #${r.id} client>`);
  const liveMail = readEmailConfig(A.live).cfg;
  if (isObj(liveMail)) { addRedaction(liveMail.user, "<smtp user>"); addRedaction(liveMail.pass, "<smtp password>"); }
  // The delete command names the run folder verbatim, so no form of its path may redact (the home folder, the user
  // name, an email, a name, the live copy's path as a prefix), and none of " ' ` $ ! may break its quoting. The same
  // for the live copy's path (judged before its own "<live-copy>" redaction is added).
  const pathForms = (p) => [...new Set([p, p.split(path.sep).join("/")])];
  const redactsTo = (p) => pathForms(p).map(redact).find((r, i) => r !== pathForms(p)[i]) ?? null;
  const onD = "put it on another drive, as F2a does (D:\\switch-copy): for example D:\\crm-rehearse\\<UTC stamp>";
  const liveRedacted = redactsTo(A.live);
  if (liveRedacted) throw new CouldNotRun(`--live-copy is refused: its path holds a value this tool redacts (it prints as ${liveRedacted}), so this run could not name it; ${onD}`);
  addRedaction(A.live, "<live-copy>"); addRedaction(A.live.split(path.sep).join("/"), "<live-copy>");
  const outRedacted = redactsTo(A.out);
  if (outRedacted) throw new CouldNotRun(`--out is refused: its path holds a value this tool redacts (it prints as ${outRedacted}), so the command that deletes it could not name it; ${onD}`);
  if (UNQUOTABLE_RE.test(A.out)) throw new CouldNotRun(`--out is refused: its path holds one of " ' \` $ !, which would break the delete command's quoting; ${onD}`);
  // What ran: this script, the app's server, tool and preload, pinned by sha256 (and git blob ids, which a commit can
  // be checked against with git ls-tree), and the app tree's HEAD with every uncommitted path.
  const gitIn = (dir, args) => { try { return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", timeout: 20000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
  const head = gitIn(A.app, ["rev-parse", "HEAD"]); const dirty = gitIn(A.app, ["status", "--porcelain"]);
  R.tree = head ? `${head.slice(0, 12)}${dirty ? " (with uncommitted changes)" : ", clean"}` : "not a git tree";
  const blobWord = (dir, rel) => {
    const blob = gitIn(dir, ["hash-object", "--", rel]); const atHead = gitIn(dir, ["rev-parse", `HEAD:${rel}`]);
    return `git blob ${blob ?? "-"} (${!blob ? "git could not tell" : blob === atHead ? "the same as HEAD's" : atHead ? "NOT HEAD's" : "not in HEAD"})`;
  };
  const SELF = fileURLToPath(import.meta.url);
  const selfRel = path.relative(REPO, SELF).split(path.sep).join("/");
  const appCode = gitIn(A.app, ["status", "--porcelain", "--", "server", "src", "package.json", "package-lock.json"]);
  const dirtyList = (dirty || "").split(/\r?\n/).filter(Boolean).map((l) => l.trim());
  R.pins = [
    `this script (${selfRel}): sha256 ${sha256(fs.readFileSync(SELF))}; ${blobWord(REPO, selfRel)} of the repository holding it`,
    `the app's server/index.js: sha256 ${sha256(fs.readFileSync(path.join(A.app, "server", "index.js")))}; ${blobWord(A.app, "server/index.js")}`,
    `the app's tools/live/crm-clean-start.mjs: sha256 ${sha256(fs.readFileSync(TOOL))}; ${blobWord(A.app, "tools/live/crm-clean-start.mjs")}`,
    `the app's tools/live/preload-loopback.mjs: sha256 ${sha256(fs.readFileSync(PRELOAD))}; ${blobWord(A.app, "tools/live/preload-loopback.mjs")}`,
    `the app tree: HEAD ${head ?? "- (not a git tree)"}; server/, src/, package.json, package-lock.json ${appCode === "" ? "as committed at HEAD" : appCode === null ? "(git could not tell)" : `CHANGED: ${appCode.split(/\r?\n/).map((l) => l.trim()).join(", ")}`}`,
    `the app tree's uncommitted paths: ${dirtyList.length ? `${dirtyList.slice(0, 20).join(", ")}${dirtyList.length > 20 ? `, and ${dirtyList.length - 20} more` : ""}` : "none"}`,
  ];
  for (const p of R.pins) info("what runs", p);
  fs.mkdirSync(path.dirname(A.out), { recursive: true });
  OUT = A.out;
  fs.mkdirSync(OUT); outMade = true;
  // The delete command, printed now (before any live data goes in), so that a run killed hard still leaves it on screen.
  info("the run folder is made; it will hold live data. To delete it (also printed at the end; each line says \"deleted\" only once the folder is gone)");
  for (const l of deleteLines()) out(l instanceof Verbatim ? new Verbatim(`    ${l.text}`) : `    ${l}`);
  makeUserOnly(OUT);
  const outAcl = aclState(OUT);
  grade(outAcl.ok, "the run folder (--out) is new, outside OneDrive, and created this user only", outAcl.word);
  if (!outAcl.ok) throw new CouldNotRun("the run folder is not this user only; nothing with live data goes into it");
  // Graded, but it does not stop the rehearsal (the copy is the main builder's; fix it with the icacls line of
  // docs/switch-over-runbook.md F2a). Every other failure before the phases does.
  const liveAcl = aclState(A.live);
  if (!grade(liveAcl.ok, "the live copy's folder is this user only (read, not changed)", liveAcl.word)) LIVE_ACL_FAILS = 1;
  let t = performance.now();
  const liveBefore = manifest(A.live);
  LIVE_BEFORE = liveBefore;
  fs.writeFileSync(path.join(OUT, "live-copy.before.sha"), shaFileText(liveBefore), { flag: "wx" });
  R.liveFiles = fileCount(liveBefore); R.liveDots = dotCount(liveBefore);
  info("the live copy is hashed", `${R.liveFiles} file(s), ${R.liveDots} of them dot-files, in ${[...liveBefore.values()].filter((v) => v.type === "dir").length} sub-folder(s): out/live-copy.before.sha (${secs(performance.now() - t)})`);
  const oddHashed = [...liveBefore].filter(([, v]) => v.type !== "file" && v.type !== "dir").map(([k]) => k);
  if (!grade(oddHashed.length === 0, "the live copy holds only folders and regular files (no link, junction or other entry)", oddHashed.join(", "))) {
    throw new CouldNotRun("the live copy gained a link or another entry after the first look; nothing is copied");
  }
  T.push(["setup and hashing", performance.now() - tStart]);

  // ══ 2 · the plan, on the live copy itself (read only) ═══════════════════════════════════════════════
  section("2 the plan, on the live copy itself");
  t = performance.now();
  const PLAN = path.join(OUT, "plan.json");
  const pl = tool(["plan", "--data-dir", A.live, "--tree", A.app, "--out", PLAN]);
  writeText(path.join(OUT, "plan.txt"), `${pl.stdout}${pl.stderr ? `\n[stderr]\n${pl.stderr}` : ""}`);
  T.push(["plan", performance.now() - t]);
  if (!grade(pl.status === 0 && fs.existsSync(PLAN), "the tool's plan mode on the live copy exits 0 and writes out/plan.json", `exit ${pl.status}${pl.stderr ? `: ${pl.stderr.trim().split("\n")[0].slice(0, 200)}` : ""}`)) {
    throw new CouldNotRun("the plan could not be made (see out/plan.txt)");
  }
  const plan = readJson(PLAN);
  const recomputed = sha256(JSON.stringify({ steps: plan.steps, stops: plan.stops }));
  grade(plan.format === 2 && /^[0-9a-f]{64}$/.test(plan.planSha256) && recomputed === plan.planSha256,
    "the plan is format 2, and its planSha256 is the SHA-256 of JSON.stringify({steps, stops}) (recomputed here)", `planSha256 ${plan.planSha256}`);
  R.planSha = plan.planSha256; R.planCounts = plan.counts; R.steps = plan.steps; R.stops = plan.stops;
  const planText = pl.stdout;
  for (const l of planText.split(/\r?\n/).filter((x) => /^(clients|opportunities|engagements|crmDeliveryRows):/.test(x))) info("plan", l);
  info("plan", `${plan.steps.length} step(s): ${PHASES.map((p) => `${p} ${plan.steps.filter((s) => s.phase === p).length}`).join(", ")}; ${plan.stops.length} stop(s)`);
  for (const s of plan.stops) info("plan STOP", `${s.kind} #${s.id}: ${s.reason}`);
  if (plan.stops.length) info("plan", "a stop halts the CRM part at the engagements phase: its script will refuse (the main builder and the operator decide)");
  // The mock's project table: the projects of the planned retire rows (read from the live copy's engagements.json).
  const liveRows = listIn(A.live, "engagements.json");
  for (const s of plan.steps.filter((x) => x.action === "retire")) {
    const row = liveRows.find((r) => isObj(r) && positive(r.id) === s.id);
    const pid = positive(row?.projectId);
    if (pid) mock.plannedProjects.add(pid);
  }
  for (const pid of A.activeProjects) mock.activeProjects.add(pid);
  const strayActive = [...A.activeProjects].filter((p) => !mock.plannedProjects.has(p));
  info("the Odoo mock's project table", `archived (active false): ${[...mock.plannedProjects].filter((p) => !mock.activeProjects.has(p)).map((p) => `#${p}`).join(", ") || "none"}; active (--odoo-active-projects): ${[...mock.activeProjects].map((p) => `#${p}`).join(", ") || "none"}${strayActive.length ? ` (${strayActive.map((p) => `#${p}`).join(", ")} not a planned row's project)` : ""}; any other id: not found`);
  for (const [i, p] of A.phases.entries()) {
    const skipped = PHASES.slice(0, PHASES.indexOf(p)).filter((q) => !A.phases.includes(q) && plan.steps.some((s) => s.phase === q));
    if (skipped.length && i === 0) info("WARNING", `--phases skips ${skipped.join(", ")}, which the plan has steps in: the check mode is cumulative, so the check after ${p} will FAIL`);
  }

  // ══ 3 · the scrubbed temp copy ══════════════════════════════════════════════════════════════════════
  section("3 the scrubbed temp copy (out/work)");
  t = performance.now();
  WORK = path.join(OUT, "work");
  mkUserOnlyDir(WORK, "out/work");
  DATA = path.join(WORK, "data"); BEFORE = path.join(WORK, "before"); SESSIONS = path.join(WORK, "sessions");
  for (const d of ["tmp", "home", "sessions"]) fs.mkdirSync(path.join(WORK, d));
  DOTENV = path.join(WORK, "no-such-dotenv", ".env");
  fs.cpSync(A.live, DATA, { recursive: true });
  const copied = manifest(DATA);
  const dataReal = fs.lstatSync(DATA).isDirectory() && !fs.lstatSync(DATA).isSymbolicLink();
  grade(dataReal && manifestDiff(copied, liveBefore).length === 0 && [...copied.values()].every((v) => v.type === "file" || v.type === "dir"),
    "out/work/data is a real folder and a byte copy of the live copy (every file, dot-files included; no link)", `${fileCount(copied)} file(s)${dataReal ? "" : "; out/work/data is NOT a real folder"}`);
  ADMIN_PW = `Rehearse-${crypto.randomBytes(12).toString("hex")}!`;
  SESSION_SECRET = crypto.randomBytes(24).toString("hex");
  STAND_IN_KEY = `rehearse-stand-in-${crypto.randomBytes(8).toString("hex")}`;
  addRedaction(ADMIN_PW, "<pw>"); addRedaction(SESSION_SECRET, "<secret>");
  const hashPassword = await appHashPassword(A.app);
  const scrub = scrubAccounts(path.join(DATA, "accounts.json"), ADMIN_PW, hashPassword);
  const mail = scrubEmailConfig(DATA);
  const changedByScrub = manifestDiff(manifest(DATA), liveBefore);
  grade(J(changedByScrub) === J(["accounts.json", ...(mail.changed ? ["email-config.json"] : [])]) && scrub.onlyThose && mail.onlyThose,
    "the scrub changed accounts.json (in it only the password hashes and the invitation/reset token fields) and email-config.json (in it only the SMTP host, user and password), nothing else",
    `${changedByScrub.join(", ") || "nothing"}; ${scrub.accounts} account(s): #1 given this run's random password, ${scrub.unusable} hash(es) made unusable, ${scrub.tokens} token field(s) nulled; email-config.json ${!mail.present ? "absent (the server's defaults are blank)" : mail.changed ? `blanked: ${mail.blanked.join(", ")}` : "held no SMTP host, user or password"}`);
  const tempMail = readEmailConfig(DATA);
  const mailLeft = smtpSet(tempMail.cfg);
  grade(mailLeft.length === 0, "no SMTP host, user or password is left in the temp copy's email-config.json", `${tempMail.present ? "present" : "absent"}; ${mailLeft.length ? `still set: ${mailLeft.join(", ")}` : "none set"}`);
  const liveAcc = listIn(A.live, "accounts.json"); const tempAcc = listIn(DATA, "accounts.json");
  const liveHashes = new Set(liveAcc.filter((a) => isObj(a) && typeof a.passwordHash === "string" && a.passwordHash).map((a) => a.passwordHash));
  const left = tempAcc.filter((a) => isObj(a) && liveHashes.has(a.passwordHash)).length;
  grade(liveHashes.size > 0 && left === 0, "no password hash of the live copy is left in the temp copy", `${liveHashes.size} in the live copy; ${left} left`);
  const tokensLeft = tempAcc.reduce((n, a) => n + (isObj(a) ? Object.keys(a).filter((k) => isTokenKey(k) && a[k] !== null && a[k] !== undefined).length : 0), 0);
  grade(tokensLeft === 0, "no invitation or reset token is left in the temp copy", `${tokensLeft} left`);
  grade(!fs.existsSync(DOTENV), "DOTENV_CONFIG_PATH names a file that does not exist");
  T.push(["scrubbed copy", performance.now() - t]);
  if (gateFails()) throw new CouldNotRun("a setup row failed; no server is started");

  // ══ 4 · the mock; 5 · the boot ═════════════════════════════════════════════════════════════════════
  section("4 the loopback Odoo mock; 5 the boot");
  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(PORTS.MOCK, "127.0.0.1", resolve); });
  mockUp = true;
  info("the Odoo mock", `127.0.0.1:${PORTS.MOCK}; reads answered, every other method refused and counted as a write`);
  t = performance.now();
  mock.phase = "boot";
  const h = await boot(PORTS.SERVER);
  T.push(["boot (to sign-in, trigger line included)", performance.now() - t]);

  // ══ 6 · the snapshot right after the boot ══════════════════════════════════════════════════════════
  section("6 out/work/before (right after the boot)");
  fs.cpSync(DATA, BEFORE, { recursive: true });
  const bootChanged = manifestDiff(manifest(BEFORE), manifest(DATA));
  grade(bootChanged.length === 0, "out/work/before is a byte copy of the data right after the boot", bootChanged.join(", "));
  const byBoot = manifestDiff(manifest(BEFORE), liveBefore).filter((k) => !changedByScrub.includes(k));
  const crmByBoot = byBoot.filter((k) => STORE_FILES.includes(k));
  grade(crmByBoot.length === 0, "the boot changed none of the four CRM stores (crm-records, crm-sequence, engagements, engagement-sequence): the plan made on the live copy is the plan of this data",
    crmByBoot.join(", "));
  info(`files the boot and the sign-in added or changed (besides the scrubbed ${changedByScrub.join(" and ")})`, byBoot.join(", ") || "none");
  if (gateFails()) throw new CouldNotRun("a boot row failed; no phase is run");

  // ══ 7 · the phases ═════════════════════════════════════════════════════════════════════════════════
  let rowStopIds = [];
  let allRan = true;
  const stopAfter = (phase) => {
    allRan = false;
    for (const q of PHASES.slice(PHASES.indexOf(phase) + 1)) if (A.phases.includes(q)) R.notRun.push(`${q} (stopped: a row of ${phase} failed)`);
  };
  for (const phase of PHASES) {
    if (!A.phases.includes(phase)) { allRan = false; R.notRun.push(`${phase} (not in --phases)`); continue; }
    if (interrupted) throw new CouldNotRun(`interrupted (${interrupted})`);
    section(`7 phase ${phase}`);
    const failBefore = counts.FAIL;
    const tp = performance.now();
    mock.phase = phase;
    const steps = plan.steps.filter((s) => s.phase === phase);
    const P = { phase, planned: steps.length, sent: 0, ok2xx: 0, rowStops: [], lines: [], result: null, check: null, ms: 0, byAction: new Map(), odoo: "none" };
    R.phases.push(P);
    const CONSOLE = path.join(OUT, `console-${phase}.js`);
    const em = tool(["console", "--plan", PLAN, "--approved-sha", plan.planSha256, "--phases", phase, "--out", CONSOLE]);
    const text = em.status === 0 && fs.existsSync(CONSOLE) ? fs.readFileSync(CONSOLE, "utf8") : "";
    if (!grade(em.status === 0 && text.split("\n")[0].includes(`planSha256 ${plan.planSha256};`),
      `${phase}: the console mode emits the script (exit 0), its first line naming the planSha256`, `exit ${em.status}${em.stderr ? `: ${em.stderr.trim().split("\n")[0].slice(0, 160)}` : ""}`)) { P.result = "not emitted"; stopAfter(phase); break; }
    for (const l of `${em.stdout}${em.stderr}`.split(/\r?\n/).filter((x) => x.startsWith("WARNING"))) info(phase, l);
    const rec = []; const m0 = mock.calls.length;
    const run = await runScript(text, shim(h, rec));
    const writes = rec.filter((r) => r.method !== "GET");
    const printed = undoListFrom(run.logs);
    fs.writeFileSync(path.join(OUT, `undo-${phase}.json`), `${JSON.stringify(printed ?? [])}\n`, { flag: "wx" });
    const reqLines = rec.map((r, i) => `${String(i + 1).padStart(3)} ${r.method} ${r.url} -> ${r.status}${r.code ? ` ${r.code}` : ""} (${Math.round(r.ms)} ms)${r.notifications ? `; notifications +${r.notifications.length}${r.notifications.length ? ` [${r.notifications.map((n) => `${n.type} audience=${n.audience} target=${n.targetAccountId ?? "-"}`).join("; ")}]` : ""}; audit +${r.audit.length}${r.audit.length ? ` [${r.audit.join(" | ")}]` : ""}; odoo ${tally(r.odoo)}` : ""}`);
    writeText(path.join(OUT, `phase-${phase}.txt`), [`# console-${phase}.js run by Node in a vm with the __crmFetch shim; its printed output:`, ...run.logs,
      ...(run.error ? [`# the script threw: ${run.error}`] : []), "", "# every request it sent (notifications.json and audit-log.json diffed around each write):", ...reqLines].join("\n"));
    P.result = logLine(run.logs, "RESULT:");
    P.sent = writes.length;
    P.ok2xx = writes.filter((w) => w.status >= 200 && w.status < 300).length;
    P.lines = run.logs.filter((l) => /^(REFUSED|STOPPED|POSSIBLY APPLIED|ROW STOP|WARNING)/.test(l));
    for (const l of run.logs.filter((x) => /^(planSha256 verified|signed in|done:|RESULT:|REFUSED|STOPPED|POSSIBLY APPLIED|ROW STOP|WARNING|row stop:)/.test(x))) out(`    | ${l}`);
    grade(run.error === null && logLine(run.logs, "planSha256 verified") === `planSha256 verified: ${plan.planSha256}` && (P.result || "").startsWith("RESULT: completed"),
      `${phase}: the script verified the planSha256 and finished ("RESULT: completed")`, `${P.result || "no RESULT line"}${run.error ? `; threw: ${run.error.split("\n")[0]}` : ""}`);
    const sentWords = writes.map((w) => `${w.method} ${w.url} ${w.body}`);
    const planWords = steps.map((s) => `${s.method} ${s.path} ${JSON.stringify(s.body)}`);
    const refused = (P.result || "").startsWith("RESULT: refused");
    if (refused) {
      // A refusal is the RESULT row's FAIL above; what is graded here is that it wrote nothing.
      grade(writes.length === 0, `${phase}: the script REFUSED, and sent no write (only reads)`, `${writes.length} write(s); ${rec.length} request(s)`);
    } else if ((P.result || "").startsWith("RESULT: completed")) {
      grade(J(sentWords) === J(planWords), `${phase}: it sent exactly the plan's ${steps.length} step(s) of the phase, in order (method, path, body)`, `${writes.length} write(s) sent`);
    } else {
      // Stopped: what was sent must be the plan's first steps, in order, and nothing after the stop.
      grade(J(sentWords) === J(planWords.slice(0, sentWords.length)), `${phase}: the script STOPPED; what it sent is the plan's first ${sentWords.length} step(s) of the phase, in order, and nothing after the stop`,
        `${writes.length} of ${steps.length} write(s) sent`);
    }
    grade(rec.length > 0 && `${rec[0].method} ${rec[0].url}` === "GET /integrations/odoo/me" && rec.every((r) => r.credentials === "include"),
      `${phase}: its first request is GET /me, and every request is credentials:"include"`);
    if (!refused) grade(J(printed) === J(run.result), `${phase}: the printed undo list is the one the script returned (out/undo-${phase}.json, ${(printed || []).length} entr${(printed || []).length === 1 ? "y" : "ies"})`);
    // Each step's answer, and the retire phase's row stops against the plan's expectation for each row.
    steps.forEach((s, i) => {
      const w = writes[i];
      if (!w) return;
      const key = actionKey(s);
      if (!P.byAction.has(key)) P.byAction.set(key, { steps: 0, ok: 0, other: [], notes: [], audit: 0 });
      const e = P.byAction.get(key);
      e.steps += 1; if (w.status >= 200 && w.status < 300) e.ok += 1; else e.other.push(`#${s.id} ${w.status} ${w.code || "-"}`);
      for (const n of w.notifications || []) e.notes.push(`#${s.id}: ${n.type} audience=${n.audience} target=${n.targetAccountId ?? "-"}${n.closingManagerAccountId ? ` closingManager=${n.closingManagerAccountId}` : ""}`);
      e.audit += (w.audit || []).length;
      if (s.action === "retire" && w.status === 409 && ["ROW_NOT_STALE", "HANDOVER_NOT_DONE"].includes(w.code)) P.rowStops.push({ n: s.n, id: s.id, code: w.code });
    });
    // The routes are audited: each step answered 2xx wrote at least one audit entry, and a refused one wrote none.
    const auditOdd = writes.map((w, i) => ({ w, s: steps[i] })).filter(({ w }) => (w.status >= 200 && w.status < 300) !== ((w.audit || []).length > 0))
      .map(({ w, s }) => `${s ? `${s.kind} #${s.id}` : w.url} ${w.status}: audit +${(w.audit || []).length}`);
    if (writes.length) grade(auditOdd.length === 0, `${phase}: every step answered 2xx wrote its audit entry, and no refused step wrote one`, auditOdd.join(", "));
    if (phase === "retire") {
      const want = steps.map((s) => `row #${s.id} ${predictRetire(planText, s.id) ?? "(no expectation in the plan)"}`);
      const got = steps.map((s, i) => `row #${s.id} ${writes[i] ? (writes[i].status === 200 ? "200" : `${writes[i].status} ${writes[i].code || "-"}`) : "not sent"}`);
      grade(J(want) === J(got), "retire: each row's answer is what the plan expects for it under the mock's answers (retired, or a row stop with its code)",
        `plan: ${want.join(", ") || "no row"}; app: ${got.join(", ") || "no row"}`);
      rowStopIds = P.rowStops.map((x) => x.id);
      for (const rs of P.rowStops) {
        R.rowStops.push(rs);
        const row = liveRows.find((r) => isObj(r) && positive(r.id) === rs.id);
        info("ROW STOP (reported, not hidden)", `delivery row #${rs.id} (step ${rs.n}): 409 ${rs.code}; project #${positive(row?.projectId) ?? "none"}${mock.activeProjects.has(positive(row?.projectId)) ? ", which the mock answered ACTIVE (--odoo-active-projects)" : ""}; the row stays live, and the checks expect it unretired`);
      }
      // The route reads Odoo once for a row it did not refuse first (a CRM row, not retired, its handover done, a
      // project named): answered 200, or ROW_NOT_STALE from the read itself.
      const reads = mock.calls.slice(m0).filter((c) => c.model === "project.project" && c.call === "read");
      for (const c of reads) info("retire: Odoo read", readWord(c));
      const projectOf = (id) => positive(liveRows.find((r) => isObj(r) && positive(r.id) === id)?.projectId);
      const wantReads = steps.filter((s, i) => writes[i] && projectOf(s.id) && (writes[i].status === 200 || (writes[i].status === 409 && writes[i].code === "ROW_NOT_STALE"))).map((s) => `[${projectOf(s.id)}]`);
      const gotReads = reads.map((c) => J(c.ids));
      grade(J(gotReads) === J(wantReads) && reads.every((c) => J(c.fields) === J(["id", "active"]) && c.activeTest === false),
        "retire: one project read per row that reached Odoo, of that row's project (fields id, active; active_test false)", `read ${gotReads.join(" ") || "none"}; expected ${wantReads.join(" ") || "none"}`);
    }
    const phaseCalls = mock.calls.slice(m0);
    P.odoo = tally(phaseCalls);
    grade(writesOf(phaseCalls).length === 0, `${phase}: no Odoo write (and no unexpected call) reached the mock`, `${phaseCalls.length} call(s): ${P.odoo}`);
    // The check mode on the live temp DATA_DIR, against the snapshot after the boot.
    const ckArgs = ["check", "--data-dir", DATA, "--tree", A.app, "--before-dir", BEFORE, "--phase-done", phase,
      ...(rowStopIds.length && (phase === "retire" || phase === "clients") ? ["--expect-unretired", rowStopIds.join(",")] : [])];
    const ck = tool(ckArgs);
    writeText(path.join(OUT, `check-${phase}.txt`), `$ crm-clean-start.mjs check --phase-done ${phase}${rowStopIds.length && (phase === "retire" || phase === "clients") ? ` --expect-unretired ${rowStopIds.join(",")}` : ""} (--data-dir out/work/data --before-dir out/work/before)\n${ck.stdout}${ck.stderr ? `\n[stderr]\n${ck.stderr}` : ""}`);
    P.check = (ck.stdout.match(/^check: .*$/m) || [`(no RESULT line; exit ${ck.status})`])[0];
    R.checks.push(`${phase}: ${P.check}`);
    for (const l of ck.stdout.split(/\r?\n/).filter((x) => /^(FAIL|INFO)/.test(x))) out(`    | ${l}`);
    grade(ck.status === 0 && / 0 FAIL$/.test(P.check), `${phase}: the check mode on the live temp DATA_DIR (--phase-done ${phase}, --before-dir out/work/before) passes`, `${P.check}; exit ${ck.status}`);
    P.ms = performance.now() - tp;
    T.push([`phase ${phase}`, P.ms]);
    if (counts.FAIL > failBefore) { stopAfter(phase); break; }
  }

  // ══ 8 · after all four: the final check, the views, the Odoo calls ═══════════════════════════════════
  if (allRan && !gateFails()) {
    section("8 after all four phases");
    t = performance.now();
    mock.phase = "views";
    const ckAll = tool(["check", "--data-dir", DATA, "--tree", A.app, "--before-dir", BEFORE, "--phase-done", "all", ...(rowStopIds.length ? ["--expect-unretired", rowStopIds.join(",")] : [])]);
    writeText(path.join(OUT, "check-all.txt"), `$ crm-clean-start.mjs check --phase-done all${rowStopIds.length ? ` --expect-unretired ${rowStopIds.join(",")}` : ""} (--data-dir out/work/data --before-dir out/work/before)\n${ckAll.stdout}${ckAll.stderr ? `\n[stderr]\n${ckAll.stderr}` : ""}`);
    R.finalCheck = (ckAll.stdout.match(/^check: .*$/m) || [`(no RESULT line; exit ${ckAll.status})`])[0];
    R.checks.push(`all: ${R.finalCheck}`);
    for (const l of ckAll.stdout.split(/\r?\n/).filter((x) => /^(FAIL|INFO)/.test(x))) out(`    | ${l}`);
    grade(ckAll.status === 0 && / 0 FAIL$/.test(R.finalCheck), "check --phase-done all passes (every client both flags, no live engagement, no open deal, only the row stops live, Today and Reports count no deal, only planned records changed)", R.finalCheck);
    const get = (url) => httpReq(h.port, "GET", url, { cookie: h.cookie });
    const recs = listIn(BEFORE, "crm-records.json");
    const companies = [...new Set([1, 2, ...recs.filter((r) => isObj(r) && ["client", "opportunity", "engagement"].includes(r.kind)).map((r) => r.companyId)])].filter(positive).sort((x, y) => x - y);
    for (const companyId of companies) {
      const want = recs.filter((r) => isObj(r) && r.kind === "client" && r.companyId === companyId).length;
      const cl = await get(`/integrations/crm/clients?companyId=${companyId}&includeArchived=1`);
      const both = (cl.json?.clients || []).filter((c) => c.archived === true && c.excludeFromFigures === true).length;
      // includeArchived=1: every client is archived by now, and the lists leave an archived client's records out by
      // default (operator, 28 Sep), so a read without it would count nothing and prove nothing.
      const opps = await get(`/integrations/crm/opportunities?companyId=${companyId}&includeArchived=1`);
      const engs = await get(`/integrations/crm/engagements?companyId=${companyId}&includeCancelled=1&includeArchived=1`);
      const engsDefault = await get(`/integrations/crm/engagements?companyId=${companyId}&includeCancelled=1`);
      const oppsDefault = await get(`/integrations/crm/opportunities?companyId=${companyId}&includeLost=1&includeSigned=1`);
      const oppsAll = await get(`/integrations/crm/opportunities?companyId=${companyId}&includeLost=1&includeSigned=1&includeArchived=1`);
      const queue = await get(`/integrations/crm/handovers?companyId=${companyId}&includeDone=1`);
      const today = await get(`/integrations/crm/today?companyId=${companyId}`);
      const rp = await get(`/integrations/crm/reports?companyId=${companyId}`);
      const r = rp.json || {};
      const live = (engs.json?.engagements || []).filter((e) => ["provisional", "active"].includes(e.state)).length;
      const todayCounts = [...Object.values(today.json?.stats || {}).map((v) => v?.count), ...(today.json?.digest || []).map((d) => d.count)];
      const reportCounts = { mix: ["new_client", "expansion", "reactivation", "renewal"].map((k) => r.revenueMix?.[k]?.count).concat([r.revenueMix?.unattributed]),
        lost: r.lost?.count, lapsed: r.lapsed?.count, cohort: r.funnel?.cohort, renewed: r.renewals?.renewed?.count, rlapsed: r.renewals?.lapsed?.count,
        overdue: r.renewals?.overdueNow, services: r.servicesPerClient?.clients, dubai: r.dubai?.clients?.length };
      const reportZero = reportCounts.mix.every((n) => n === 0) && Object.entries(reportCounts).filter(([k]) => k !== "mix").every(([, n]) => n === 0);
      const view = `company ${companyId}: clients ${both}/${cl.json?.clients?.length ?? "-"} archived+left out (store ${want}); open opportunities ${opps.json?.opportunities?.length ?? "-"}; live engagements ${live}; handover queue ${queue.json?.clients?.length ?? "-"}, done ${queue.json?.done?.length ?? "-"}; /today ${todayCounts.join(",") || "-"}; /reports ${reportZero ? "all 0" : J(reportCounts)}`;
      R.views.push(view);
      grade(cl.status === 200 && cl.json?.clients?.length === want && both === want, `views company ${companyId}: Clients (includeArchived=1) lists its ${want} client(s), every one archived and left out of figures`, view);
      grade(opps.status === 200 && opps.json?.opportunities?.length === 0 && engs.status === 200 && live === 0 && engs.json?.unsignedExposure?.count === 0,
        `views company ${companyId}: no open opportunity (archived clients' included); no engagement provisional or active; no unsigned exposure`,
        `opportunities ${opps.status}/${opps.json?.opportunities?.length}; engagements ${engs.status}, live ${live}, unsigned ${engs.json?.unsignedExposure?.count}`);
      // Operator, 28 Sep: the default lists hold no archived client's engagement or deal (cancelled, lost and signed
      // ones included); Show archived (includeArchived=1) brings back every one in the store, marked clientArchived.
      const storeCount = (kind) => recs.filter((x) => isObj(x) && x.kind === kind && x.companyId === companyId).length;
      const marked = (list) => (Array.isArray(list) ? list : []).filter((x) => x?.clientArchived === true).length;
      const [storeEngs, storeOpps] = [storeCount("engagement"), storeCount("opportunity")];
      grade(engsDefault.status === 200 && engsDefault.json?.engagements?.length === 0 && oppsDefault.status === 200 && oppsDefault.json?.opportunities?.length === 0,
        `views company ${companyId}: the default lists show no archived client's record (Engagements with cancelled; the pipeline with lost and signed)`,
        `engagements ${engsDefault.status}/${engsDefault.json?.engagements?.length}; opportunities ${oppsDefault.status}/${oppsDefault.json?.opportunities?.length}`);
      grade(engs.json?.engagements?.length === storeEngs && marked(engs.json?.engagements) === storeEngs
        && oppsAll.status === 200 && oppsAll.json?.opportunities?.length === storeOpps && marked(oppsAll.json?.opportunities) === storeOpps,
        `views company ${companyId}: Show archived lists every engagement (${storeEngs}) and deal (${storeOpps}) in the store, each marked clientArchived`,
        `engagements ${engs.json?.engagements?.length} (${marked(engs.json?.engagements)} marked); opportunities ${oppsAll.status}/${oppsAll.json?.opportunities?.length} (${marked(oppsAll.json?.opportunities)} marked)`);
      grade(queue.status === 200 && queue.json?.clients?.length === 0 && queue.json?.done?.length === 0, `views company ${companyId}: the handover queue and its done list are empty`,
        `${queue.status}; ${queue.json?.clients?.length} queued, ${queue.json?.done?.length} done`);
      grade(today.status === 200 && todayCounts.length > 0 && todayCounts.every((n) => n === 0) && rp.status === 200 && reportZero,
        `views company ${companyId}: /today counts no deal (every stat and digest row 0); /reports counts none (mix, lost, lapsed, funnel, renewals, services, Dubai)`,
        `today ${today.status} [${todayCounts.join(",")}]; reports ${rp.status} ${J(reportCounts)}`);
    }
    T.push(["final check and views", performance.now() - t]);
  } else R.notes.push(`step 8 (check --phase-done all, the views) not run: ${allRan || R.notRun.some((n) => n.includes("stopped")) ? "a row failed, and the run stopped there" : "--phases did not select every phase"}`);
  const allCalls = mock.calls;
  grade(writesOf(allCalls).length === 0, "the whole run: no Odoo write and no unexpected call reached the mock", `${allCalls.length} call(s): ${tally(allCalls)}`);
}

// ══ 9 · stop, copy, hash again, ports ════════════════════════════════════════════════════════════════════
async function finish() {
  const t = performance.now();
  const killed = new Set();
  for (let i = 0; i < 200 && children.some(alive); i += 1) {
    for (const p of children) if (alive(p) && !killed.has(p)) { killed.add(p); try { p.kill(); } catch { /* gone */ } }
    await sleep(50);
  }
  if (mockUp) { await new Promise((r) => mockServer.close(() => r())); mockUp = false; }
  await sleep(300);
  if (server) {
    grade(server.exited && !children.some(alive), "the server is stopped (every process this run started has exited)",
      server.signal ? `ended by ${server.signal}` : `exit code ${server.code}`);
    const bad = server.lines.filter((l) => BAD_BOOT_RE.test(l));
    grade(bad.length === 0, "the whole server journal (boot to stop): no store=unavailable and no ABORTED line", bad.map((l) => l.slice(0, 120)).join(" | "));
    try { writeText(path.join(OUT, "server-journal.txt"), server.lines.join("\n")); } catch { /* written once */ }
  }
  if (DATA && fs.existsSync(DATA) && !interrupted) {
    AFTER = path.join(OUT, "after-stores");
    try {
      mkUserOnlyDir(AFTER, "out/after-stores");
      fs.cpSync(DATA, AFTER, { recursive: true });
      const d = manifestDiff(manifest(AFTER), manifest(DATA));
      grade(d.length === 0, "out/after-stores is a byte copy of the final data (for the main builder's step 6)", `${fileCount(manifest(AFTER))} file(s)`);
    } catch (e) { grade(false, "out/after-stores is a byte copy of the final data", String(e?.message || e)); }
  }
  if (outMade && LIVE_BEFORE && fs.existsSync(A.live)) {
    const liveAfter = manifest(A.live);
    try { fs.writeFileSync(path.join(OUT, "live-copy.after.sha"), shaFileText(liveAfter), { flag: "wx" }); } catch { /* written once */ }
    const before = new Map(); // from the .before.sha plus the in-memory manifest of step 1
    const beforeText = fs.existsSync(path.join(OUT, "live-copy.before.sha")) ? fs.readFileSync(path.join(OUT, "live-copy.before.sha"), "utf8") : null;
    if (beforeText !== null) {
      for (const l of beforeText.split("\n").filter(Boolean)) { const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(l); if (m) before.set(m[2], m[1]); }
      const afterFiles = new Map([...liveAfter].filter(([, v]) => v.type === "file").map(([k, v]) => [k, v.sha]));
      const changed = [...new Set([...before.keys(), ...afterFiles.keys()])].filter((k) => before.get(k) !== afterFiles.get(k)).sort();
      const mt = manifestDiff(LIVE_BEFORE, liveAfter, { mtime: true });
      R.liveSame = changed.length === 0 && mt.length === 0;
      grade(R.liveSame, "the live copy is unchanged: every file's sha256 (out/live-copy.before.sha = .after.sha), size and mtime, and no entry added or removed",
        `${afterFiles.size} file(s)${changed.length || mt.length ? `; changed: ${[...new Set([...changed, ...mt])].join(", ")}` : ""}`);
    }
  }
  const free = [];
  for (const p of PORT_LIST) free.push(`${p} ${(await portFree(p)) ? "free" : "TAKEN"}`);
  R.portsFree = free.every((x) => x.endsWith("free"));
  grade(R.portsFree, `every port this run used is free again (127.0.0.1, 0.0.0.0 and ::): ${free.join(", ")}`);
  T.push(["stop, copy, hash, ports", performance.now() - t]);
}

// ══ 10 · the report ═══════════════════════════════════════════════════════════════════════════════════════
// The command that deletes the run folder, naming its real path (Verbatim: never redacted). Step 1 refused any --out
// whose path redacts or breaks the quoting; this checks again with every redaction known now, and prints no command
// rather than a wrong one. Each line prints "the run folder is deleted" only when the folder was there and is gone.
function deleteLines() {
  if (!outMade) return ["(no run folder was made)"];
  const fwd = OUT.split(path.sep).join("/");
  if (redact(OUT) !== OUT || redact(fwd) !== fwd || UNQUOTABLE_RE.test(OUT)) {
    return ["(no delete command: the run folder's path now holds a value this tool redacts. Delete the folder you gave as --out by hand)"];
  }
  const bash = `test -d "${fwd}" && rm -rf "${fwd}" && test ! -e "${fwd}" && echo "the run folder is deleted"`;
  const ps = `if (Test-Path -LiteralPath '${OUT}' -PathType Container) { Remove-Item -LiteralPath '${OUT}' -Recurse -Force; if (Test-Path -LiteralPath '${OUT}') { 'NOT deleted' } else { 'the run folder is deleted' } } else { 'no such folder: nothing deleted' }`;
  return WIN ? [new Verbatim(`Git Bash:   ${bash}`), new Verbatim(`PowerShell: ${ps}`)] : [new Verbatim(bash)];
}
function report(why) {
  const L = [];
  const c = R.planCounts;
  L.push("crm-clean-start-rehearse REPORT");
  L.push(`started ${R.startedAt.toISOString()}, finished ${new Date().toISOString()} (UTC); node ${process.version}; app tree ${R.tree ?? "-"}`);
  if (R.pins.length) { L.push("what ran:"); for (const p of R.pins) L.push(`  ${p}`); }
  L.push(`planSha256 (the fingerprint of the step list): ${R.planSha ?? "(no plan)"}`);
  if (c) {
    L.push("counts (the plan, on the live copy):");
    L.push(`  clients:          total ${c.clients.total}, toArchive ${c.clients.toArchive}, alreadyDone ${c.clients.alreadyDone}`);
    L.push(`  opportunities:    total ${c.opportunities.total}, toLose ${c.opportunities.toLose}, lostAlready ${c.opportunities.lostAlready}, signed ${c.opportunities.signed}, handledByEngagementStep ${c.opportunities.handledByEngagementStep}`);
    L.push(`  engagements:      total ${c.engagements.total}, toComplete ${c.engagements.toComplete}, toLapse ${c.engagements.toLapse}, toCancelViaLost ${c.engagements.toCancelViaLost}, alreadyEnded ${c.engagements.alreadyEnded}, stop ${c.engagements.stop}`);
    L.push(`  crmDeliveryRows:  total ${c.crmDeliveryRows.total}, retired ${c.crmDeliveryRows.retired}, toRetire ${c.crmDeliveryRows.toRetire}`);
    L.push(`  steps ${R.steps.length} (${PHASES.map((p) => `${p} ${R.steps.filter((s) => s.phase === p).length}`).join(", ")}); stops ${R.stops.length}${R.stops.length ? `: ${R.stops.map((s) => `${s.kind} #${s.id}`).join(", ")}` : ""}`);
  }
  L.push(`Odoo mock: project.project read answers archived for the projects of the planned retire rows (${[...mock.plannedProjects].filter((p) => !mock.activeProjects.has(p)).map((p) => `#${p}`).join(", ") || "none"}), active for --odoo-active-projects (${[...mock.activeProjects].map((p) => `#${p}`).join(", ") || "none"}), not found for any other id.`);
  L.push("  So the retire phase is rehearsed as after the other lane's step 3 (the Odoo archive): an assumption, not a measurement of live Odoo.");
  L.push("  On the day, a row whose project is still active stops 409 ROW_NOT_STALE, and a row whose CRM engagement's handover is not done stops 409 HANDOVER_NOT_DONE, whatever Odoo says.");
  L.push("per phase:");
  for (const P of R.phases) {
    L.push(`  ${P.phase.padEnd(11)} steps ${P.planned}, sent ${P.sent}, 2xx ${P.ok2xx}, row stops ${P.rowStops.length}${P.rowStops.length ? ` (${P.rowStops.map((x) => `row #${x.id} 409 ${x.code}`).join(", ")})` : ""}; ${secs(P.ms)}`);
    L.push(`  ${"".padEnd(11)} ${P.result ?? "(no RESULT line)"}`);
    for (const l of P.lines.filter((x) => !x.startsWith("ROW STOP"))) L.push(`  ${"".padEnd(11)} ${l}`);
    L.push(`  ${"".padEnd(11)} ${P.check ?? "(check not run)"}`);
  }
  for (const n of R.notRun) L.push(`  not run: ${n}`);
  L.push(`row stops (rows the retire left live, reported; the main builder decides): ${R.rowStops.length
    ? R.rowStops.map((x) => `delivery row #${x.id} (step ${x.n}) 409 ${x.code}`).join(", ") : R.phases.some((p) => p.phase === "retire") ? "none" : "(the retire phase did not run)"}`);
  L.push("checks' RESULT lines:");
  for (const l of R.checks) L.push(`  ${l}`);
  if (!R.checks.length) L.push("  none");
  if (R.views.length) { L.push("views after the run (GET, as #1):"); for (const v of R.views) L.push(`  ${v}`); }
  L.push("per action (answers; notifications gained, notifications.json diffed around every write; audit entries):");
  const all = new Map();
  for (const P of R.phases) for (const [k, v] of P.byAction) {
    if (!all.has(k)) all.set(k, { steps: 0, ok: 0, other: [], notes: [], audit: 0 });
    const e = all.get(k); e.steps += v.steps; e.ok += v.ok; e.other.push(...v.other); e.notes.push(...v.notes); e.audit += v.audit;
  }
  for (const [k, v] of all) L.push(`  ${k.padEnd(43)} steps ${String(v.steps).padEnd(4)} 2xx ${String(v.ok).padEnd(4)}${v.other.length ? ` other: ${v.other.join(", ")};` : ""} notifications ${v.notes.length ? v.notes.join("; ") : "none"}; audit entries ${v.audit}`);
  if (!all.size) L.push("  none (no step was sent)");
  L.push(`Odoo calls: ${mock.calls.length} in all; writes and unexpected calls ${writesOf(mock.calls).length}`);
  for (const ph of [...new Set(mock.calls.map((x) => x.phase))]) L.push(`  ${ph}: ${tally(mock.calls.filter((x) => x.phase === ph))}`);
  for (const x of mock.calls.filter((y) => y.model === "project.project" && y.call === "read")) L.push(`  ${readWord(x)}`);
  L.push(`timings: ${T.map(([k, ms]) => `${k} ${secs(ms)}`).join("; ")}`);
  L.push(`live copy: ${R.liveFiles ?? "-"} file(s) (${R.liveDots ?? "-"} dot-files); hashed before and after: ${R.liveSame === null ? "not compared" : R.liveSame ? "unchanged (byte-identical, same sizes and mtimes)" : "CHANGED"}`);
  L.push(`ports ${PORT_LIST.join(", ")}: ${R.portsFree === null ? "not proved" : R.portsFree ? "free again" : "NOT free"}`);
  for (const n of R.notes) L.push(`note: ${n}`);
  if (failedRows.length) { L.push("FAILED rows:"); for (const f of failedRows) L.push(`  - ${f}`); }
  L.push(`the run folder holds live data (the scrubbed copy, before, after-stores, the server journal); delete it when the main builder is done with it (a line says "the run folder is deleted" only once it is gone):`);
  for (const l of deleteLines()) L.push(l instanceof Verbatim ? new Verbatim(`  ${l.text}`) : `  ${l}`);
  L.push(`crm-clean-start-rehearse: ${counts.PASS} PASS, ${counts.FAIL} FAIL${why ? ` (${why})` : ""}`);
  out(""); out("== REPORT");
  for (const l of L) out(l);
  if (outMade) {
    try { writeLines(path.join(OUT, "REPORT.txt"), L); } catch { /* written once */ }
    try { writeLog(path.join(OUT, "rehearse.log")); } catch { /* written once */ }
  }
}

let finishing = null;
async function end(exitCode, why) {
  if (finishing) return finishing;
  finishing = (async () => {
    try { await finish(); } catch (e) { grade(false, "the clean-up", String(e?.message || e)); }
    report(why);
    return counts.FAIL ? Math.max(exitCode, 1) : exitCode;
  })();
  return finishing;
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  try {
    process.on(sig, () => {
      if (interrupted) { process.exit(2); return; }
      interrupted = sig;
      out(""); out(`INTERRUPTED (${sig}): stopping every process this run started, then proving the ports free`);
      counts.FAIL += 1; failedRows.push(`interrupted (${sig})`);
      end(2, `stopped early: ${sig}`).then(() => process.exit(2), () => process.exit(2));
    });
  } catch { /* a signal this platform cannot watch */ }
}
process.on("exit", () => { for (const p of children) if (alive(p)) { try { p.kill(); } catch { /* gone */ } } });

let exitCode = 0;
try {
  await main();
  exitCode = counts.FAIL ? 1 : 0;
} catch (e) {
  if (!interrupted) {
    out(`${e instanceof CouldNotRun ? "COULD NOT RUN" : "REHEARSAL ERROR"}: ${e instanceof CouldNotRun ? e.message : e?.stack || e}`);
    counts.FAIL += 1; failedRows.push(`could not run: ${String(e?.message || e).split("\n")[0].slice(0, 200)}`);
  }
  exitCode = 2;
}
if (!interrupted) {
  const code = await end(exitCode, exitCode === 2 ? "stopped early: could not run" : "");
  process.exitCode = code;
  setTimeout(() => process.exit(code), 3000).unref();
}
