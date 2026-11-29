// R-32 / UID 1616 — the notification tray survives a restart.
//
// EXERCISED, NOT READ. Every row boots the REAL server against a seeded temporary DATA_DIR, drives it
// over HTTP with a real signed-in session, restarts it, and asserts on what came back and what landed on
// disk. A persistence claim that has never been restarted is a description of one.
//
// SAFETY — each pin is here rather than left to the ambient environment:
//   DATA_DIR    a fresh temp dir per row. Never the real store.
//   SESSION_DIR a temp dir. The session store is shared and cookies ignore ports, so an unpinned scratch
//               boot can sign the operator out of the real server.
//   ODOO_URL    pinned to an unreachable local port. NEITHER Odoo host is a sandbox — not the test server
//               and certainly not production.
//   API_PORT    a distinct high port PER BOOT. Reusing one port lets a lingering child answer for the new
//               one, which reads as a byte-identical before/after and is indistinguishable from success.
//   NODE_ENV    "production" for boot-only rows. The rows that drive HTTP boot as "development" instead,
//               because the session cookie is `secure: isProd || COOKIE_SECURE` and a secure cookie is
//               withheld over plain http — sign-in returns 200 and sets nothing, so every tray read comes
//               back 401 and reads as an empty tray. That is exactly a row passing for the wrong reason,
//               and it is why `unread` is asserted alongside the count rather than the count alone.
//               isProd otherwise gates only static SPA serving; nothing on the notification path reads it.
//   AZURE_*     obviously-fake but NON-EMPTY: msalClient is constructed unconditionally at module load and
//               MSAL throws invalid_client_credential on an empty secret, so the server cannot reach any
//               line without these (UID 1531). No network call happens at construction.
//
// WHAT CANNOT BE DRIVEN FROM HERE, MEASURED RATHER THAN ASSUMED:
//   All 26 pushNotification call sites sit behind `hasOdooConfig() && odooBaseUrl().includes(TEST_HOST)`
//   or behind an executeOdoo call. There is NO push reachable without Odoo. So the save path is exercised
//   end-to-end through POST /notifications/read — a real route, a real mutation, a real write — and the
//   push site's own save is covered by a static row asserting it calls the same one function. That row is
//   labelled STATIC and is weaker than the others on purpose; it is not presented as a runtime proof.
//
// Run: node docs/r32-notification-persistence-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const BASE_REV = "d0a6854";
const ADMIN = { email: "r32-fixture@example.invalid", password: "R32-fixture-password-not-a-secret" };
const DAY = 86400000;
const HTTP_ENV = "development";   // see the NODE_ENV note above

let portSeq = 5320;
const results = [];
const check = (name, want, got) => results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got) });

// A server that never listened is NOT a finding — it is a failure to look, and the two must not share an
// exit code. Every block asserts it listened and then stops the run with exit 2 if it did not, carrying
// the child's own log out so the reason is visible rather than inferred.
class CouldNotLook extends Error {}
function mustListen(s, tag) {
  check(`control (${tag}) — the server booted and listened`, true, s.listening === true);
  if (!s.listening) throw new CouldNotLook(`${tag}: server never listened. Child log:\n${s.log() || "<no output>"}`);
  return s;
}

// ── base tree ───────────────────────────────────────────────────────────────────────────────────
// Materialised INSIDE server/ so __dirname, cwd and node_modules resolution are byte-identical to the
// real entry point. Anywhere else and a difference in the harness could be mistaken for a difference in
// the code. Swept at startup and on exit — signal handlers do not fire while execFileSync blocks.
const BASE_ENTRY = path.join(APP, "server", ".r32-base-index.js");
const sweep = () => { try { fs.rmSync(BASE_ENTRY, { force: true }); } catch {} };
sweep();
process.on("exit", sweep);
fs.writeFileSync(BASE_ENTRY, execFileSync("git", ["show", `${BASE_REV}:server/index.js`], { cwd: APP, maxBuffer: 64 * 1024 * 1024 }));

const childEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^AZURE_/.test(k) || /^SMTP_/.test(k)) delete e[k];
  return e;
};

function freshRoot(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `r32-${tag}-`));
  const DATA_DIR = path.join(root, "data");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(root, "sessions"), { recursive: true });
  // Accounts must exist or the empty-DATA_DIR guard treats this as a fresh store.
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), "[]\n");
  return { root, DATA_DIR, SESSION_DIR: path.join(root, "sessions") };
}

// Boot and WAIT FOR IT TO LISTEN. Resolving early would make a crashed server look like an empty tray.
function boot({ entry = path.join(APP, "server", "index.js"), DATA_DIR, SESSION_DIR, NODE_ENV = "production" }) {
  const port = portSeq++;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [entry], {
      cwd: APP,
      env: {
        ...childEnv(),
        DATA_DIR, SESSION_DIR,
        ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"),
        ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_API_KEY: "none",
        API_PORT: String(port), PORT: String(port),
        NODE_ENV,
        SESSION_SECRET: "r32-fixture-not-a-real-secret-value-000000",
        ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, ADMIN_NAME: "R32 Fixture",
        AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
        AZURE_TENANT_ID: "common",
        AZURE_CLIENT_SECRET: "r32-fixture-value-not-a-credential",
        AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let settled = false;
    const handle = {
      port, log: () => out,
      stop: () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once("exit", () => r()); try { child.kill(); } catch { r(); } }),
    };
    const settle = (listening) => { if (settled) return; settled = true; handle.listening = listening; resolve(handle); };
    const onData = (d) => {
      out += d;
      // EADDRINUSE means an OLD process is answering this port and every later assertion is about it.
      if (/EADDRINUSE/.test(out)) settle(false);
      if (new RegExp(`running on http[^\\n]*${port}`).test(out)) settle(true);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", () => settle(false));
    setTimeout(() => settle(false), 30000);
  });
}

async function signIn(port) {
  const r = await fetch(`http://127.0.0.1:${port}/integrations/odoo/signin`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ADMIN),
  });
  const raw = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")].filter(Boolean);
  return { ok: r.status === 200, cookie: raw.map((c) => String(c).split(";")[0]).join("; ") };
}
const get = async (port, cookie, p) =>
  (await fetch(`http://127.0.0.1:${port}${p}`, { headers: { cookie } })).json();
// EVERY tray read goes through this. A 401 answers `{error}` with no `notifications` key, which
// `(x.notifications || []).length` renders as a perfectly convincing empty tray — and an empty tray is
// the exact thing several rows are trying to distinguish. So an unauthenticated or malformed read is
// raised as could-not-look, never counted as zero. This is not hypothetical: the first run of this
// harness booted in production mode, express-session withheld the secure cookie over http, and SIX rows
// reported "0 notifications" from a 401 — including the BASE row, which PASSED for the wrong reason.
async function tray(port, cookie) {
  const r = await fetch(`http://127.0.0.1:${port}/integrations/odoo/notifications`, { headers: { cookie } });
  const body = await r.json().catch(() => null);
  if (r.status !== 200 || !Array.isArray(body?.notifications) || typeof body.unread !== "number") {
    throw new CouldNotLook(`tray read on :${port} was not a tray — HTTP ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
  }
  return body;
}
const post = async (port, cookie, p, body) =>
  (await fetch(`http://127.0.0.1:${port}${p}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body || {}) })).json();

const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const entry = (id, extra = {}) => ({
  id, type: "notice", message: `R32 seeded entry ${id}`, taskId: null, projectId: null,
  audience: "all", targetUser: null, createdAt: iso(id * 1000), read: false, ...extra,
});
const seedNotifications = (DATA_DIR, value) =>
  fs.writeFileSync(path.join(DATA_DIR, "notifications.json"), typeof value === "string" ? value : JSON.stringify(value, null, 2));
const readTray = (DATA_DIR) => {
  const p = path.join(DATA_DIR, "notifications.json");
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return "UNPARSEABLE"; }
};

let couldNotLook = null;
try {

// ════════════════════════════════════════════════════════════════════════════════════════════════
// BASE — the failing state, at d0a6854
// ════════════════════════════════════════════════════════════════════════════════════════════════
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("base");
  seedNotifications(DATA_DIR, [entry(1), entry(2), entry(3)]);
  const before = fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8");
  const s = mustListen(await boot({ entry: BASE_ENTRY, DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "base");
  const { ok, cookie } = await signIn(s.port);
  check("BASE control — signed in against the base server", true, ok);
  const shown = await tray(s.port, cookie);
  // THE FAILING STATE. Three entries are on disk; the base server shows none, because it never reads
  // the file. The same indifference is what loses them on the way out.
  check("BASE — three notifications on disk, and the tray shows NONE (the file is never read)",
    { seeded: 3, shown: 0 }, { seeded: 3, shown: shown.notifications.length });
  await post(s.port, cookie, "/integrations/odoo/notifications/read", {});
  await s.stop();
  check("BASE — after a session and a mark-read, the file is byte-identical (it is never written)",
    true, fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8") === before);
}
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("base-nofile");
  const s = mustListen(await boot({ entry: BASE_ENTRY, DATA_DIR, SESSION_DIR }), "base-nofile");
  await s.stop();
  check("BASE — no notifications.json is ever created (nothing writes one)", null, readTray(DATA_DIR));
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// BRANCH — round trip, read state, and the restart
// ════════════════════════════════════════════════════════════════════════════════════════════════
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("roundtrip");
  seedNotifications(DATA_DIR, [entry(1), entry(2), entry(3)]);

  const a = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "roundtrip-first");
  const sa = await signIn(a.port);
  check("control — signed in", true, sa.ok);
  const trayA = await tray(a.port, sa.cookie);
  check("the tray on disk is LOADED at boot — all three visible, none read",
    { shown: 3, unread: 3 }, { shown: trayA.notifications.length, unread: trayA.unread });

  const marked = await post(a.port, sa.cookie, "/integrations/odoo/notifications/read", { ids: [2] });
  check("marking one read reports exactly one transition", 1, marked.marked);
  await a.stop();

  // THE RESTART. A different process, the same DATA_DIR.
  const b = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "roundtrip-RESTART");
  const sb = await signIn(b.port);
  const shown = (await tray(b.port, sb.cookie)).notifications;
  // Count asserted in the SAME expression as the predicate: `.every()` on an empty array is true, and a
  // tray that lost everything would otherwise pass this row.
  check("SURVIVES THE RESTART — all three came back, with the same ids",
    { n: 3, ids: [1, 2, 3] }, { n: shown.length, ids: shown.map((x) => x.id).sort((p, q) => p - q) });
  check("READ STATE SURVIVES — exactly the one marked is read, and exactly two are not",
    { read: [2], unread: 2 },
    { read: shown.filter((x) => x.read).map((x) => x.id), unread: shown.filter((x) => !x.read).length });
  check("the boot log names where it loaded from and how many", true,
    /\[notifications\] loaded 3 of 3 entry\(ies\) from notifications\.json/.test(b.log()));
  check("the id sequence resumes ABOVE the highest on disk (a collision would mark the wrong entry read)",
    true, /next id 4\b/.test(b.log()));
  await b.stop();
}

// ── first boot: no file at all ──────────────────────────────────────────────────────────────────
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("firstboot");
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "firstboot — no file at all");
  const { cookie } = await signIn(s.port);
  const t = await tray(s.port, cookie);
  check("FIRST BOOT — empty tray, and it is not an error (a 401 would raise, not read as empty)",
    { shown: 0, unread: 0 }, { shown: t.notifications.length, unread: t.unread });
  check("FIRST BOOT — says so plainly", true, /first boot, starting with an empty tray/.test(s.log()));
  // Asserts what THIS round owns — that no NOTIFICATION backup was taken — not that the backups directory
  // is absent. It is not: other stores' boot migrations back up on a first boot too, so the original form
  // of this row encoded the tree's current state and would have gone red the moment an unrelated store
  // took a copy. The filtered LIST is the `got`, so a failure names the file instead of a count.
  const backupDir = path.join(DATA_DIR, "backups");
  check("FIRST BOOT — no notification backup is taken for a file that does not exist", [],
    (fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : []).filter((f) => f.startsWith("notifications.")));
  check("FIRST BOOT — writes no file until something actually happens", null, readTray(DATA_DIR));
  await s.stop();
}

// ── malformed: unparseable, and wrong top-level type ─────────────────────────────────────────────
for (const [tag, body, why] of [
  ["badjson", "{ this is not json", /not valid JSON/],
  ["badtype", JSON.stringify({ notifications: [] }), /top level is object, expected an array/],
]) {
  const { DATA_DIR, SESSION_DIR } = freshRoot(tag);
  seedNotifications(DATA_DIR, body);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), `MALFORMED ${tag} — the boot must SURVIVE`);
  check(`MALFORMED (${tag}) — the refusal names the reason`, true, why.test(s.log()) && /UID 1616/.test(s.log()));
  const backups = fs.existsSync(path.join(DATA_DIR, "backups")) ? fs.readdirSync(path.join(DATA_DIR, "backups")) : [];
  const mine = backups.filter((f) => f.includes("notifications.pre-malformed-1616"));
  // The backup is what makes refusing safe: the next push overwrites the original. Asserting it EXISTS
  // and that the log points at it — a refusal without a recoverable copy is fail-open, not conservative.
  check(`MALFORMED (${tag}) — backed up into DATA_DIR/backups, exactly one copy, and the log gives the path`,
    { copies: 1, logged: true }, { copies: mine.length, logged: /Original backed up to .*backups/.test(s.log()) });
  check(`MALFORMED (${tag}) — the backup holds the ORIGINAL bytes`, body,
    mine.length === 1 ? fs.readFileSync(path.join(DATA_DIR, "backups", mine[0]), "utf8") : "<no backup>");
  const { cookie } = await signIn(s.port);
  check(`MALFORMED (${tag}) — starts empty; no notification is invented`, 0, (await tray(s.port, cookie)).notifications.length);
  await s.stop();
}

// ── malformed at the ENTRY level: one bad row must not cost the tray ─────────────────────────────
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("badrows");
  seedNotifications(DATA_DIR, [
    entry(1),
    null,                                     // dropped
    { id: 2, message: "" },                   // dropped: no message
    // Ticket 1888 made read state per person: the legacy `read` flag now decides only a row addressed to ONE account,
    // so this row is addressed to the signed-in Administrator (the seeded admin, #1), or its repair would be invisible.
    entry(3, { read: "yes", targetAccountId: 1 }),  // repaired: non-boolean read ⇒ UNREAD, never read
    entry(4, { createdAt: "not-a-date" }),    // repaired: oldest sentinel, then pruned by retention
    "a string",                               // dropped
  ]);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "BAD ROWS — the boot must survive");
  const { cookie } = await signIn(s.port);
  const shown = (await tray(s.port, cookie)).notifications;
  check("BAD ROWS — the two usable recent rows survive, the three unusable rows and old malformed timestamp are dropped",
    { n: 2, ids: [1, 3] }, { n: shown.length, ids: shown.map((x) => x.id).sort((p, q) => p - q) });
  check("BAD ROWS — a non-boolean `read` resolves to UNREAD (the conservative direction, never 'already seen')",
    { id: 3, read: false }, { id: 3, read: shown.find((x) => x.id === 3)?.read });
  check("BAD ROWS — the counts are reported, not swallowed", true,
    /dropped 3 unusable entry\(ies\)/.test(s.log()) && /repaired 2 entry\(ies\)/.test(s.log()));
  await s.stop();
  {
    // ── a message read from disk gets the same character class and bound as a pushed one ──────────
    // A hand-edited or corrupted file was the one route into the tray that skipped neutraliseForLedger
    // entirely. The seeded message carries a newline and a control character; both are stripped, because
    // a notification is one line in a tray.
    const { DATA_DIR: D2, SESSION_DIR: S2 } = freshRoot("neutralise");
    seedNotifications(D2, [entry(1, { message: "line one\nline twobell" })]);
    const n = mustListen(await boot({ DATA_DIR: D2, SESSION_DIR: S2, NODE_ENV: HTTP_ENV }), "neutralise-on-load");
    const { cookie: c2 } = await signIn(n.port);
    const msg = (await tray(n.port, c2)).notifications[0]?.message ?? "";
    check("LOADED MESSAGE — neutralised on the way in, exactly as a pushed one is",
      { newline: false, control: false, kept: true },
      { newline: /\n/.test(msg), control: /[ --]/.test(msg), kept: msg.includes("line one") });
    check("LOADED MESSAGE — the repair is reported", true, /repaired 1 entry\(ies\).*message/.test(n.log()));
    await n.stop();
  }
  {
    // ── duplicate ids: two entries sharing an id are marked read together ─────────────────────────
    const { DATA_DIR: D3, SESSION_DIR: S3 } = freshRoot("dupeid");
    seedNotifications(D3, [entry(7), { ...entry(7), message: "second entry, same id" }, entry(9)]);
    const d = mustListen(await boot({ DATA_DIR: D3, SESSION_DIR: S3, NODE_ENV: HTTP_ENV }), "duplicate-ids");
    const { cookie: c3 } = await signIn(d.port);
    const ids = (await tray(d.port, c3)).notifications.map((x) => x.id);
    check("DUPLICATE IDS — all three entries survive and every id is now distinct",
      { n: 3, distinct: 3 }, { n: ids.length, distinct: new Set(ids).size });
    const r = await post(d.port, c3, "/integrations/odoo/notifications/read", { ids: [7] });
    check("DUPLICATE IDS — marking id 7 read marks exactly ONE entry, not two", 1, r.marked);
    check("DUPLICATE IDS — the reassignment is reported", true, /DUPLICATE id/.test(d.log()));
    await d.stop();
  }
  {
    // ── an oversized file must not throw the spread ───────────────────────────────────────────────
    // 200_000 entries is past the engine's argument limit for `splice(i, 0, ...clean)`. Retention would
    // discard everything over the cap moments later, so the surplus is dropped BEFORE the spread. Without
    // that, the boot dies inside the very function whose job is to survive a bad file.
    const { DATA_DIR: D4, SESSION_DIR: S4 } = freshRoot("huge");
    seedNotifications(D4, Array.from({ length: 200_000 }, (_, i) => entry(i + 1)));
    const h = mustListen(await boot({ DATA_DIR: D4, SESSION_DIR: S4 }), "oversized file — the boot must survive");
    await h.stop();
    check("OVERSIZED FILE — the boot survives and the tray is capped, not thrown",
      { onDisk: 200, threw: false },
      { onDisk: (readTray(D4) || []).length, threw: /RangeError|too many arguments/i.test(h.log()) });
  }
  // A load that changed the tray writes it back, so the file matches memory from that instant.
  const onDisk = readTray(DATA_DIR);
  check("BAD ROWS — the repaired tray is written back to disk", 2, Array.isArray(onDisk) ? onDisk.length : -1);
}

// ── retention: the age cap, and one entry proven pruned ──────────────────────────────────────────
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("age");
  seedNotifications(DATA_DIR, [
    entry(1, { createdAt: iso(2 * DAY) }),     // fresh — kept
    entry(2, { createdAt: iso(200 * DAY) }),   // 200 days — pruned
    entry(3, { createdAt: iso(89 * DAY) }),    // just inside 90 — kept
    entry(4, { createdAt: iso(91 * DAY) }),    // just outside 90 — pruned
    entry(5, { createdAt: "not-a-date" }),     // unparseable — oldest sentinel, then pruned
  ]);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "retention-age");
  const { cookie } = await signIn(s.port);
  const shown = (await tray(s.port, cookie)).notifications;
  check("RETENTION (age 90d) — the two older than 90 days are pruned, the boundary pair is right",
    { n: 2, ids: [1, 3] }, { n: shown.length, ids: shown.map((x) => x.id).sort((p, q) => p - q) });
  check("RETENTION — an entry with an UNPARSEABLE date is oldest after repair and cannot displace valid rows",
    false, shown.some((x) => x.id === 5));
  check("RETENTION — the prune is reported with the rule", true,
    /3 pruned by retention \(newest 200, max 90d\)/.test(s.log()));
  await s.stop();
  const onDisk = readTray(DATA_DIR);
  check("RETENTION — the pruned tray is persisted, so the file cannot grow without bound",
    2, Array.isArray(onDisk) ? onDisk.length : -1);
}

// ── retention: the count cap ─────────────────────────────────────────────────────────────────────
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("count");
  seedNotifications(DATA_DIR, Array.from({ length: 205 }, (_, i) => entry(i + 1)));
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "retention-count, 205 seeded");
  await s.stop();
  const onDisk = readTray(DATA_DIR);
  check("RETENTION (count 200) — 205 in, 200 kept, and the file on disk is the capped tray",
    200, Array.isArray(onDisk) ? onDisk.length : -1);
}

// ── the sweep does not duplicate across a restart ────────────────────────────────────────────────
// The brief's premise was that the dedupe lived in memory. MEASURED: both sweeps that can push more than
// once dedupe against state that was ALREADY on disk before this round — `rule.seen` in automations.json
// and `eng.generatedPeriods` in engagements.json. The row proves the restart does not clear either.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("dedupe");
  const SEEN = [101, 102, 103];
  const PERIODS = ["2026-06", "2026-07"];
  fs.writeFileSync(path.join(DATA_DIR, "automations.json"), JSON.stringify(
    [{ id: "overdue_alert", type: "overdue_alert", enabled: true, config: {}, seen: SEEN, lastRun: null, lastCount: 0 }], null, 2));
  fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify(
    [{ id: 1, clientName: "R32", service: "s", type: "retainer", status: "active", generatedPeriods: PERIODS }], null, 2));
  const a = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "dedupe-first");
  await a.stop();
  const b = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "dedupe-RESTART");
  await b.stop();
  const auto = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "automations.json"), "utf8"));
  const eng = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "engagements.json"), "utf8"));
  check("DEDUPE — the automation `seen` set survives two restarts (it was ALREADY persisted, not in memory)",
    SEEN, auto.find((a) => a.id === "overdue_alert")?.seen);
  check("DEDUPE — `generatedPeriods` survives two restarts, so the monthly catch-up cannot re-push",
    PERIODS, eng[0]?.generatedPeriods);
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// R-35 — THE LOAD PATH'S OWN ORDERING, AND THE COPY IT DOES NOT TAKE
// ══════════════════════════════════════════════════════════════════════════════════════════════════

// AGED_MS is comfortably past the 90-day cutoff; FRESH_MS comfortably inside it. Both are stated as
// literals rather than derived from the server's constants: a fixture that reads the bound it is testing
// moves with it and stops testing anything.
const AGED_MS = 200 * DAY;
const FRESH_MS = 60 * 60 * 1000;
const agedEntry = (id) => entry(id, { createdAt: iso(AGED_MS + id * 1000), message: `R35 aged ${id}` });
const freshEntry = (id) => entry(id, { createdAt: iso(FRESH_MS + id * 1000), message: `R35 fresh ${id}` });
// 250 aged + 10 fresh. 260 > the 200 count cap, so the cap has to discard 60 of them, and WHICH 60 is
// the whole question.
const AGED = Array.from({ length: 250 }, (_, i) => agedEntry(1000 + i));
const FRESH = Array.from({ length: 10 }, (_, i) => freshEntry(1 + i));
const FRESH_IDS = FRESH.map((e) => e.id).sort((a, b) => a - b);

// The exact R-35 reproduction: malformed rows arrive first-class in the file, while the genuine rows
// are valid and recent. Stable ids, not counts or route slices, are the assertion surface.
const MALFORMED_250 = Array.from({ length: 250 }, (_, i) => entry(2000 + i, {
  createdAt: "not-a-timestamp",
  message: `R35 malformed ${2000 + i}`
}));
const GENUINE_60 = Array.from({ length: 60 }, (_, i) => freshEntry(3000 + i));
const GENUINE_60_IDS = GENUINE_60.map((e) => e.id).sort((a, b) => a - b);

// ── ITEM 1: the same records, two file orders ──────────────────────────────────────
// The two boots differ in NOTHING but the order of the array in the file. If the surviving set differs,
// then file position decided it, and position is not a property of the records.
{
  const survivorsFor = async (tag, value) => {
    const { DATA_DIR, SESSION_DIR } = freshRoot(tag);
    seedNotifications(DATA_DIR, value);
    const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), tag);
    const { ok, cookie } = await signIn(s.port);
    check(`control (${tag}) — signed in`, true, ok);
    const shown = await tray(s.port, cookie);
    await s.stop();
    return shown.notifications.map((x) => x.id).sort((a, b) => a - b);
  };
  const agedFirst = await survivorsFor("r35-aged-first", [...AGED, ...FRESH]);
  const freshFirst = await survivorsFor("r35-fresh-first", [...FRESH, ...AGED]);

  // THE ROW THE ROUND EXISTS FOR. Both sides are the ten fresh ids, so the assertion is not merely
  // 'the two agree' — two empty trays would agree. It names WHICH ten.
  check("R-35/1 — 260 records, 250 of them aged: the ten NEWEST survive, whichever end of the file they sit at",
    { agedFirst: FRESH_IDS, freshFirst: FRESH_IDS },
    { agedFirst, freshFirst });

  // Stated separately because it is the diagnosis rather than the symptom: if these two ever differ, the
  // cap ran against file position. Kept even once the row above passes — it is the one that names why.
  check("R-35/1 — the surviving set does not depend on the order of the file (position is not a property of the records)",
    { identical: true }, { identical: JSON.stringify(agedFirst) === JSON.stringify(freshFirst) });
}

// ── ITEM 1a: the exact malformed-timestamp reproduction ─────────────────────────
// 250 rows have unparseable timestamps and 60 genuine rows have valid recent timestamps. The genuine
// rows are FIRST in the input on purpose: a malformed row must not become newer during repair and push
// any genuine id out of the retention cap. The store is read back from disk, not through the route's
// independent 50-row response bound.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-malformed-250-genuine-60");
  seedNotifications(DATA_DIR, [...GENUINE_60, ...MALFORMED_250]);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "r35-malformed-250-genuine-60");
  const loaded = readTray(DATA_DIR) || [];
  await s.stop();
  const loadedIds = loaded.map((x) => x.id).sort((a, b) => a - b);
  const loadedMalformed = loaded.filter((x) => MALFORMED_250.some((m) => m.id === x.id));
  check("R-35/1e — 250 malformed timestamps + 60 genuine recent records, genuine first: all 60 genuine ids survive",
    { genuine: GENUINE_60_IDS, malformed: 0 },
    { genuine: loadedIds.filter((id) => GENUINE_60_IDS.includes(id)), malformed: loadedMalformed.length });
  check("R-35/1e — malformed rows cannot outrank or displace a valid recent row",
    { firstSixty: GENUINE_60_IDS, allValid: true },
    { firstSixty: loaded.slice(0, 60).map((x) => x.id).sort((a, b) => a - b), allValid: loaded.every((x) => GENUINE_60_IDS.includes(x.id)) });
}

// ── ITEM 1b: the cap still bounds the spread ─────────────────────────────────────
// A GUARD, NOT A REPRODUCTION — it passes before the fix as well as after, and it is here so that sorting
// cannot be the thing that removes the spread protection. `splice(i, 0, ...clean)` passes one argument
// per entry and a large enough array THROWS at boot, from inside the function whose job is to survive a
// bad file. Exercised with everything FRESH, so age cannot do the work: only the cap can.
//
// THE SUBJECT IS THE STORE, SO THE STORE IS WHAT IS READ. The first version of this row asserted 200
// against the HTTP tray and got 50, and I read that as a server defect for as long as it took to open
// the route: it answers `visible.slice(0, 50)`. The row was wrong, not the code — a store-level claim
// measured on a rendered surface that carries its own bound. The route's cap gets its own row below
// rather than being left as the thing that catches the next reader.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-cap");
  const many = Array.from({ length: 260 }, (_, i) => freshEntry(1 + i));
  seedNotifications(DATA_DIR, many);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "r35-cap");
  const { ok, cookie } = await signIn(s.port);
  check("control (r35-cap) — signed in", true, ok);
  const shown = await tray(s.port, cookie);
  await s.stop();
  // ids 1..260 with createdAt getting older as the id rises, so entry 1 is the newest and the newest 200
  // are ids 1..200. Read from the file the loader rewrote, which is the store itself.
  const onDisk = readTray(DATA_DIR) || [];
  check("R-35/1b GUARD — 260 fresh records: the cap still bounds the STORE, and keeps the NEWEST 200",
    { n: 200, newest: 1, oldest: 200 },
    { n: onDisk.length,
      newest: onDisk.length ? Math.min(...onDisk.map((x) => x.id)) : null,
      oldest: onDisk.length ? Math.max(...onDisk.map((x) => x.id)) : null });
  // The route's own bound, named. `unread` is computed from the whole scoped list rather than the slice,
  // which is what makes the two numbers differ and is why a tray read is not a store read.
  check("R-35/1b — the ROUTE answers at most 50 of them, while reporting the true unread count",
    { returned: 50, unread: 200 }, { returned: shown.notifications.length, unread: shown.unread });
}

// ── ITEM 2: a load that empties the tray leaves a recoverable copy ─────────────────────
// The malformed path already takes a copy. This is the path that reads the file SUCCESSFULLY and then
// deletes every record in it — a restart after a gap longer than the retention window. Both paths end
// with an empty tray; only one of them announces itself.
const backupsIn = (DATA_DIR) => {
  const dir = path.join(DATA_DIR, "backups");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.startsWith("notifications.")).sort();
};
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-wipe");
  // These are valid, parseable records whose retention age has expired. This is a populated-store wipe,
  // not a refusal path or an empty-file case, and the backup must contain the genuine source records.
  const all = Array.from({ length: 60 }, (_, i) => agedEntry(4000 + i));
  seedNotifications(DATA_DIR, all);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "r35-wipe");
  await s.stop();

  check("R-35/2 control — the load did empty the tray (otherwise this section proves nothing)",
    { onDisk: 0 }, { onDisk: (readTray(DATA_DIR) || []).length });

  const copies = backupsIn(DATA_DIR);
  // VERIFIED BY READING IT BACK, not by a zero exit and not by the file's existence. The count and the
  // ids both come out of the copy, so a zero-byte or truncated file cannot pass this row.
  let recovered = null;
  try { recovered = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "backups", copies[0]), "utf8")); } catch { recovered = "UNREADABLE"; }
  check("R-35/2 — a total valid-record wipe backs up before deletion, and the backup reads back all 60 genuine ids",
    { copies: 1, n: 60, ids: all.map((e) => e.id).sort((a, b) => a - b) },
    { copies: copies.length,
      n: Array.isArray(recovered) ? recovered.length : recovered,
      ids: Array.isArray(recovered) ? recovered.map((e) => e.id).sort((a, b) => a - b) : recovered });

  check("R-35/2 — the operator is told where the copy went, by path", true,
    /\[notifications\][^\n]*backed up to[^\n]*notifications\./.test(s.log()));
}
// THE OTHER SIDE OF THE CONDITION. A load that prunes SOME records takes no copy. This is a deliberate
// line and this row is where it is enforced: without it, 'back up when the tray is emptied' and 'back up
// on every boot that prunes anything' both pass, and they are different behaviours — the second fills the
// backup directory on every restart.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-partial");
  seedNotifications(DATA_DIR, [...AGED.slice(0, 5), ...FRESH.slice(0, 3)]);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "r35-partial");
  await s.stop();
  check("R-35/2 — a load that prunes SOME records but not all takes NO copy (the survivors are still on disk)",
    { survivors: 3, copies: 0 },
    { survivors: (readTray(DATA_DIR) || []).length, copies: backupsIn(DATA_DIR).length });
}

// ── ITEM 1d: MALFORMED TIMESTAMPS ARE THE OLDEST, NOT THE NEWEST ─────────────────────
// A malformed timestamp is repaired to the epoch. This row keeps the cap engaged with 201 records and
// proves the malformed record is not promoted to the newest position by repair.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-badstamp-cap");
  const many = Array.from({ length: 200 }, (_, i) => freshEntry(1 + i));   // id 1 newest … id 200 oldest
  seedNotifications(DATA_DIR, [...many, entry(7777, { createdAt: "not-a-date", message: "R35 broken stamp" })]);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "r35-badstamp-cap");
  await s.stop();
  // The STORE, not the route — 200 entries is four times what the route returns.
  const onDisk = readTray(DATA_DIR) || [];
  // All three in one comparison: the count, the malformed entry that must go, and the oldest valid row
  // that must remain because the malformed row cannot take its cap position.
  check("R-35/1d — 201 records: malformed repair sorts OLDEST and cannot displace recent valid rows",
    { n: 200, repairedDropped: true, oldestValidKept: true },
    { n: onDisk.length,
      repairedDropped: !onDisk.some((x) => x.id === 7777),
      oldestValidKept: onDisk.some((x) => x.id === 200) });
}
// ── ITEM 2b: WHAT HAPPENS WHEN THE COPY FAILS ──────────────────────────────────
// NOT IN THE BRIEF — an adversarial pass over this round found it, and it is a defect this round
// INTRODUCED. The first version of item 2 printed `Copy it aside now` on a failed copy and then fell
// straight through to the write, in the same synchronous tick. The advice named a window of zero
  // length. The malformed branch does not have this shape: it `return`s, so nothing writes until the next
// push — which is what makes its identical sentence actionable.
//
// The same file already had the right pattern thirteen lines below: runStoreMigrationOnce refuses to
// run at all when a required copy fails. This path is now the same.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-backupfail");
  const all = Array.from({ length: 60 }, (_, i) => agedEntry(5000 + i));
  seedNotifications(DATA_DIR, all);
  // backups/ occupied by a regular FILE, so mkdirSync inside backupStoreFile throws and no copy can be
  // made. A tarball extraction or a stray `touch` produces exactly this. A FULL DISK is the same shape
  // and more likely: copyFileSync needs the records' worth of blocks and fails, while writeFileSync
  // opens with 'w', truncating the original first and then writing two bytes.
  fs.writeFileSync(path.join(DATA_DIR, "backups"), "not a directory");
  const before = fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8");
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR }), "r35-backupfail");
  await s.stop();

  check("R-35/2b control — the copy really did fail (without this the row below proves nothing)",
    true, /BACKUP FAILED/.test(s.log()));
  // THE ROW. `Copy it aside now` is only advice if there is a window in which to do it.
  check("R-35/2b — when the copy FAILS the file is left INTACT, so the operator has a window",
    { onDisk: 60, byteIdentical: true },
    { onDisk: (readTray(DATA_DIR) || []).length,
      byteIdentical: fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8") === before });
  // And the message says what is true of THIS boot, rather than repeating advice that was false.
  check("R-35/2b — the operator is told the file was left alone, and what will overwrite it next",
    { leftIntact: true, namesTheNextWriter: true },
    { leftIntact: /LEFT INTACT/.test(s.log()), namesTheNextWriter: /next notification/.test(s.log()) });
}
// ── ITEM 1c: a repaired timestamp ─────────────────────────────────────────────
// Sorting by createdAt raises a question the positional cap never had to answer: where does an entry
// whose timestamp was unparseable go? The loader repairs it to NOW, so it sorts NEWEST and survives.
// That is the same direction the retention rule already chose — a malformed timestamp must never be the
// route by which a record is lost — and this row is where that direction is asserted rather than
// described.
{
  const { DATA_DIR, SESSION_DIR } = freshRoot("r35-badstamp");
  seedNotifications(DATA_DIR, [...AGED.slice(0, 3), entry(7777, { createdAt: "not-a-date", message: "R35 broken stamp" })]);
  const s = mustListen(await boot({ DATA_DIR, SESSION_DIR, NODE_ENV: HTTP_ENV }), "r35-badstamp");
  const { ok, cookie } = await signIn(s.port);
  check("control (r35-badstamp) — signed in", true, ok);
  const shown = await tray(s.port, cookie);
  await s.stop();
  check("R-35/1c — an entry with an unparseable createdAt is repaired to the oldest value and pruned",
    { ids: [] }, { ids: shown.notifications.map((x) => x.id) });
}
// ── STATIC: one write path ───────────────────────────────────────────────────────────────────────
// Labelled STATIC because it reads the source rather than running it. It is here because the push site's
// save CANNOT be driven from a fixture — no push route is reachable without Odoo — so the honest cover is
// to show the push calls the same single function that the runtime rows above proved works.
{
  const src = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
  const writers = (src.match(/writeStoreFile\(NOTIFICATIONS_PATH/g) || []).length;
  check("STATIC — exactly ONE function writes the notification file, and it goes through the store boundary",
    1, writers);
  check("STATIC — no direct fs write to the notification path bypasses the boundary",
    0, (src.match(/writeFileSync\(\s*NOTIFICATIONS_PATH/g) || []).length);
  // To the function's closing brace, not a fixed 1800 characters: the 1888 readBy field moved the save past that window.
  const push = src.slice(src.indexOf("function pushNotification("), src.indexOf("\n}", src.indexOf("function pushNotification(")));
  check("STATIC — pushNotification calls the one save (the site a fixture cannot reach without Odoo)",
    true, /notifications\.unshift\(entry\);[\s\S]{0,400}saveNotifications\(\)/.test(push));
  check("STATIC — the file lands in DATA_DIR, where the deploy's backup step copies from",
    true, /const NOTIFICATIONS_PATH = path\.join\(DATA_DIR, "notifications\.json"\)/.test(src));
}

} catch (err) {
  if (!(err instanceof CouldNotLook)) throw err;
  couldNotLook = err.message;
}

// ── report ───────────────────────────────────────────────────────────────────────────────────────
console.log("\nR-32 / UID 1616 — notification persistence\n");
let failed = 0;
for (const r of results) {
  if (!r.ok) failed += 1;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}`);
  if (!r.ok) console.log(`        want ${JSON.stringify(r.want)}\n        got  ${JSON.stringify(r.got)}`);
}
console.log(`\n  ${results.length - failed}/${results.length} passed\n`);
console.log("  Booted the real server against fresh temp DATA_DIRs, with SESSION_DIR isolated and ODOO_URL");
console.log("  pinned unreachable. Neither Odoo host was contacted and the real store was untouched.");
console.log(`  The BASE rows ran ${BASE_REV}:server/index.js, materialised into server/ and swept on exit.`);
process.exit(failed ? 1 : 0);
