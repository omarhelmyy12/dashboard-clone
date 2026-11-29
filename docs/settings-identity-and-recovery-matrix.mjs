// IDENTITY AND RECOVERY — the four things the second audit required, driven against the real server.
//
//   LEGACY   the audit log's own-events fallback: the id decides when an entry carries one, the name only
//            for rows written before the field existed, and only before the caller's last rename. The
//            withheld count must disclose the caller's own unattributed rows — the previous accounting
//            ran inside the post-ownership set, so an invisible history looked like an empty one.
//   IDS      an account id is never reissued. Delete the highest-numbered account, RESTART, invite the
//            next person: they must not inherit the departed id, or anything addressed to it.
//   TRAY     the same rename attack in notifications, the subsystem the id-first pattern came from.
//   ADMIN    the ADMIN_EMAIL restart must restore an Administrator, not the label: 38 capabilities and a
//            working reset-password, not 37 and a 403.
//   MENTION  what an @mention actually WROTE, read back from notifications.json — because the defect
//            that survived two rounds of code-reading was a default that passed its own type check.
//   CLOCK    a new account named for somebody with history must read none of it.
//   SEQUENCE losing the id high-water mark is an error, not a fresh start.//   STORE    no id the server persists is 0 — F1's shape, swept over every store this run wrote.

//
// ISOLATED: a loopback Odoo mock and the real server/index.js of the tree under test, its own scratch
// DATA_DIR, its own ports. It asserts the server it grades is its own before any row (see IDENTITY),
// because a port already held by another lane answers /me with the same 401 this harness waits for.
//
// Run: node docs/settings-identity-and-recovery-matrix.mjs
//      SIR_APP=<a checkout> node docs/settings-identity-and-recovery-matrix.mjs   (base-first)
// Env: SIR_TMP, SIR_API_PORT (5180), SIR_MOCK_PORT (5181), SIR_OUT (rows as JSON).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.SIR_APP || path.join(HERE, ".."));
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const SCRATCH = fs.mkdtempSync(path.join(process.env.SIR_TMP || os.tmpdir(), "kozman-sir-"));
const DATA_DIR = path.join(SCRATCH, "data");
const SESSION_DIR = path.join(SCRATCH, "sessions");
const API_PORT = Number(process.env.SIR_API_PORT || 5180);
const MOCK_PORT = Number(process.env.SIR_MOCK_PORT || 5181);
const BASE = `http://127.0.0.1:${API_PORT}`;
const PW = "SirHarness-2026!";
const ADMIN_EMAIL = "admin@sir.example.test";

const rows = [];
const check = (cls, name, want, got, note = "") => rows.push({ cls, name, want: String(want), got: String(got), ok: String(want) === String(got), note });

// ── loopback Odoo mock ───────────────────────────────────────────────────────────────────────────
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const model = params.args?.[3]; const method = params.args?.[4];
        // res.partner must report a name field and return rows, or the audit route cannot read the client
        // roster and withholds every entry from everyone — a zero that has nothing to do with the filter.
        if (model === "res.partner" && method === "fields_get") out = { id: { type: "integer" }, name: { type: "char" } };
        else if (model === "res.partner" && method === "search_read") out = [{ id: 501, name: "SIR Probe Client" }];
        else out = method === "fields_get" ? {} : method === "search_count" ? 0 : method === "create" ? 7 : [];
      }
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(MOCK_PORT, "127.0.0.1", resolve); })
  .catch((e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message); process.exit(2); });

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const now = new Date().toISOString();
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const person = (id, key, roleKey, roleTemplateKey, extra = {}) => ({
  id, name: `SIR ${key}`, email: `${key}@sir.example.test`, role: key, position: key, roleKey,
  ...(roleTemplateKey ? { roleTemplateKey } : {}), companyId: 1,
  allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
  status: "active", passwordHash: hash(PW), createdAt: now, invitedBy: "sir", ...extra,
});
const ADMIN = { ...person(1, "admin", "admin", "administrator"), email: ADMIN_EMAIL, companyId: undefined };
const OPS = person(6, "ops", "operations", "operations_manager");
const SENIOR = person(8, "senior", "senior", "staff_senior");
const TOP = person(9, "top", "employee", "staff_basic"); // the highest id, deleted below

fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
const writeStore = (name, value) => fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(value, null, 1));
const readStore = (name) => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), "utf8")); } catch { return null; } };
writeStore("accounts.json", [ADMIN, OPS, SENIOR, TOP]);
fs.copyFileSync(ROLES_FIXTURE, path.join(DATA_DIR, "roles.json"));
// THE MARK, as a deployment that has already issued an account has it. Without it this fixture IS the
// loss case — a populated store beside no sequence file — and the server correctly refuses to create
// accounts at all, which would make IDS and CLOCK vacuous. SEQUENCE reaches that state on purpose below.
// NOTE FOR THE DEPLOY: the live data directory has no such file yet, so the first boot of this branch
// refuses account creation until it is started once with ACCOUNT_SEQUENCE_INIT=1.
writeStore("account-sequence.json", { highWater: 9 });
// THE LEDGER AS IT WILL BE ON FIRST DEPLOY: rows that predate actorAccountId entirely, plus one written
// since. The id-only filter orphaned every one of these.
writeStore("audit-log.json", [
  { id: 1, ts: ago(90), actor: "SIR ops", category: "security", message: "legacy row written by ops" },
  { id: 2, ts: ago(80), actor: "SIR admin", category: "security", message: "legacy row written by the Administrator" },
  { id: 3, ts: ago(70), actor: "SIR ops", actorAccountId: 6, category: "security", message: "row written since the id existed" },
  { id: 4, ts: ago(60), actor: "SIR top", actorAccountId: 9, category: "security", message: "row written by the account that gets deleted" },
]);
// A legacy personal notification addressed by NAME, and one addressed by id.
writeStore("notifications.json", [
  { id: 1, type: "mention", message: "legacy mention for the senior", taskId: null, projectId: null, audience: "managers", targetUser: "SIR senior", targetAccountId: null, dedupeKey: null, createdAt: ago(50), read: false },
  { id: 2, type: "mention", message: "mention addressed by id to ops", taskId: null, projectId: null, audience: "managers", targetUser: "SIR ops", targetAccountId: 6, dedupeKey: null, createdAt: ago(40), read: false },
]);

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/sir`);
if (new URL(ODOO_URL).hostname !== "127.0.0.1") { console.error("ABORT: Odoo target is not loopback"); process.exit(2); }
const baseEnv = {
  ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  APP_BASE_URL: "https://sir.example.test",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `${BASE}/auth/callback`,
};

let srv = null; let logs = "";
let exiting = false;
const finish = (code) => {
  if (exiting) return; exiting = true;
  try { srv?.kill(); } catch {} try { mock.close(); } catch {}
  try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch {}
  process.exit(code);
};
process.on("uncaughtException", (e) => { console.error("COULD NOT LOOK:", e?.stack || e); finish(2); });
process.on("unhandledRejection", (e) => { console.error("COULD NOT LOOK:", e?.stack || e); finish(2); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function boot(label, env = {}) {
  if (srv) { srv.kill(); await sleep(600); }
  logs = "";
  srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: { ...baseEnv, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) break; } catch {}
    await sleep(250);
  }
  if (/EADDRINUSE/.test(logs)) {
    console.error(`COULD NOT LOOK (${label}): port ${API_PORT} is already in use — the server answering it is not ours.`);
    finish(2);
  }
  // IDENTITY: a foreign server has no account with this run's synthetic credential, so this fails there
  // and succeeds here. Could-not-look, never a row result.
  const probe = await fetch(`${BASE}/integrations/odoo/signin`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: PW }),
  });
  if (probe.status !== 200) {
    console.error(`COULD NOT LOOK (${label}): the server on :${API_PORT} does not hold this run's fixture (sign-in ${probe.status}).`);
    console.error(logs.split("\n").slice(-12).join("\n"));
    finish(2);
  }
  console.log(`  IDENTITY  ${label}: :${API_PORT} answers with this run's own fixture (pid ${srv.pid})`);
}
async function call(cookie, method, url, body) {
  const headers = { Cookie: cookie || "" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`${BASE}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { json = null; }
  return { status: r.status, json };
}
async function signIn(email, password = PW) {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  if (r.status !== 200 || !cookie) throw new Error(`sign-in failed for ${email}: ${r.status}`);
  return cookie;
}
const messagesOf = (feed) => (feed.json?.events || []).map((e) => String(e.message));

try {
await boot("first boot");
let adminCookie = await signIn(ADMIN_EMAIL);
let opsCookie = await signIn(OPS.email);
const seniorCookie = await signIn(SENIOR.email);

// ── MENTION: grade what the WRITE stored ───────────────────────────────────────────────────────
// targetAccountId defaults to null, Number(null) is 0, and Number.isSafeInteger(0) is true — so the id
// check passed on the default and the name resolver was never called. Every mention stored 0. Nothing
// downstream noticed, because 0 is falsy and every reader fell through to the name branch: the property
// held by accident, and two rounds read the code as working. So these rows read the STORE, not the code.
{
  const stored = () => readStore("notifications.json") || [];
  const rowSaying = (pattern) => stored().find((n) => pattern.test(String(n.message)));
  const posted = await call(adminCookie, "POST", "/integrations/odoo/tasks/4242/message",
    { body: "mention probe for the senior", mentions: [SENIOR.name], actorName: ADMIN.name });
  check("MENTION", "a staff message carrying an @mention is accepted", 201, posted.status, String(posted.json?.error || ""));
  check("MENTION", "  ...the STORED row carries the senior's id", SENIOR.id, rowSaying(/mention probe for the senior/)?.targetAccountId ?? "absent",
    "0 is the defect: the default survives a safe-integer check");
  check("MENTION", "  ...and no stored row is addressed to id 0", 0, stored().filter((n) => n.targetAccountId === 0).length);
  const tray = await call(seniorCookie, "GET", "/integrations/odoo/notifications");
  check("MENTION", "  ...and the addressee receives it", true,
    (tray.json?.notifications || []).some((n) => /mention probe for the senior/.test(String(n.message))),
    `${(tray.json?.notifications || []).length} rows`);
  const unknown = await call(adminCookie, "POST", "/integrations/odoo/tasks/4242/message",
    { body: "mention probe for nobody", mentions: ["SIR nobody at all"], actorName: ADMIN.name });
  check("MENTION", "an unresolvable name is still accepted", 201, unknown.status, String(unknown.json?.error || ""));
  check("MENTION", "  ...and stores NULL rather than 0, so the reader's bound applies", true,
    rowSaying(/mention probe for nobody/)?.targetAccountId === null,
    `stored ${JSON.stringify(rowSaying(/mention probe for nobody/)?.targetAccountId)}`);
}

// ── LEGACY: the fallback, and the honesty of the count ──────────────────────────────────────────
{
  const feed = await call(opsCookie, "GET", "/integrations/odoo/audit-log?limit=300");
  check("LEGACY", "an account still reads its own pre-id history", true,
    messagesOf(feed).includes("legacy row written by ops"), `${messagesOf(feed).length} entries`);
  check("LEGACY", "  ...and its rows written since the id existed", true, messagesOf(feed).includes("row written since the id existed"));
  check("LEGACY", "  ...and none of the Administrator's", false, messagesOf(feed).includes("legacy row written by the Administrator"));
  check("LEGACY", "the Administrator still reads the whole ledger", 4, (await call(adminCookie, "GET", "/integrations/odoo/audit-log?limit=300")).json?.events?.length ?? "none");
}
// THE RENAME, against the legacy rows this time: taking the Administrator's name must reach none of their
// history, and the response must SAY that something of the caller's own is being withheld.
{
  const renamed = await call(opsCookie, "PUT", "/integrations/odoo/accounts/6", { name: "SIR admin" });
  check("LEGACY", "the rename itself is permitted (so the rows below are not vacuous)", 200, renamed.status, String(renamed.json?.error || ""));
  opsCookie = await signIn(OPS.email); // an authority-field change ends the session
  const feed = await call(opsCookie, "GET", "/integrations/odoo/audit-log?limit=300");
  check("LEGACY", "after taking the name, NONE of the Administrator's legacy rows", false,
    messagesOf(feed).includes("legacy row written by the Administrator"), `${messagesOf(feed).length} entries`);
  check("LEGACY", "  ...its own id-stamped row still arrives", true, messagesOf(feed).includes("row written since the id existed"));
  check("LEGACY", "  ...and the withheld count DISCLOSES the unattributed row", 1, feed.json?.withheldBecause?.unattributed ?? "absent",
    "fails if the count is computed over the post-ownership set");
  check("LEGACY", "  ...and the total withheld includes it", true, Number(feed.json?.withheld || 0) >= 1, `withheld=${feed.json?.withheld}`);
}

// AWAY AND BACK — the branch's own cost, and it must be DISCLOSED rather than silent. Renaming to
// something else and back leaves the clock newer than your own pre-id rows, so they are withheld from
// you. Base kept them. The comment on the filter used to claim nothing of yours is lost; it was false.
// Both halves are asserted here: the row is gone, AND the count says a row was withheld.
{
  const away = await call(adminCookie, "PUT", "/integrations/odoo/accounts/6", { name: "SIR ops interim" });
  const back = await call(adminCookie, "PUT", "/integrations/odoo/accounts/6", { name: "SIR ops" });
  check("LEGACY", "the round trip is permitted (so the rows below are not vacuous)", "200/200",
    `${away.status}/${back.status}`, String(away.json?.error || back.json?.error || ""));
  opsCookie = await signIn(OPS.email);
  const feed = await call(opsCookie, "GET", "/integrations/odoo/audit-log?limit=300");
  check("LEGACY", "renaming away and back withholds your OWN pre-id rows", false,
    messagesOf(feed).includes("legacy row written by ops"), `${messagesOf(feed).length} entries`);
  check("LEGACY", "  ...and the count discloses the loss instead of reading zero", 1,
    feed.json?.withheldBecause?.unattributed ?? "absent", "this is the cost, stated");
}

// ── TRAY: the same rename, in notifications ─────────────────────────────────────────────────────
{
  const seniorTray = await call(seniorCookie, "GET", "/integrations/odoo/notifications");
  const seniorMessages = (seniorTray.json?.notifications || []).map((n) => String(n.message));
  check("TRAY", "the named person still receives their legacy mention", true, seniorMessages.includes("legacy mention for the senior"), `${seniorMessages.length} rows`);
  const renamed = await call(adminCookie, "PUT", "/integrations/odoo/accounts/6", { name: "SIR senior" });
  check("TRAY", "the rename to the senior's name is permitted", 200, renamed.status, String(renamed.json?.error || ""));
  opsCookie = await signIn(OPS.email);
  const opsTray = await call(opsCookie, "GET", "/integrations/odoo/notifications");
  const opsMessages = (opsTray.json?.notifications || []).map((n) => String(n.message));
  check("TRAY", "the renamer does NOT receive it", false, opsMessages.includes("legacy mention for the senior"), `${opsMessages.length} rows`);
  check("TRAY", "  ...while its own id-addressed mention still arrives", true, opsMessages.includes("mention addressed by id to ops"));
  // AMBIGUITY, now that two ACTIVE accounts carry one name: the write must address neither by id.
  // Ambiguity resolving to nothing is the guarantee; before F1 it was true only because the unreachable
  // branch stored 0 for every case alike.
  const ambiguous = await call(adminCookie, "POST", "/integrations/odoo/tasks/4242/message",
    { body: "mention probe while the name is ambiguous", mentions: [SENIOR.name], actorName: ADMIN.name });
  check("TRAY", "a mention of a name two people share is accepted", 201, ambiguous.status, String(ambiguous.json?.error || ""));
  const ambiguousRow = (readStore("notifications.json") || []).find((n) => /while the name is ambiguous/.test(String(n.message)));
  check("TRAY", "  ...and stores no id at all — guessing is the defect", true, ambiguousRow?.targetAccountId === null,
    `stored ${JSON.stringify(ambiguousRow?.targetAccountId)}`);
}

// ── IDS: delete the highest, restart, invite ────────────────────────────────────────────────────
{
  const del = await call(adminCookie, "DELETE", "/integrations/odoo/accounts/9");
  check("IDS", "the highest-numbered account is deleted", true, del.status === 200 || del.status === 204, `status ${del.status}`);
  const beforeIds = (readStore("accounts.json") || []).map((a) => a.id);
  check("IDS", "  ...and is gone from the store", false, beforeIds.includes(9), `ids ${beforeIds.join(",")}`);
  await boot("after the delete"); // the restart is the point: the sequence used to be recomputed here
  adminCookie = await signIn(ADMIN_EMAIL);
  const invited = await call(adminCookie, "POST", "/integrations/odoo/invites", {
    name: "SIR newcomer", email: "newcomer@sir.example.test", role: "Tax Associate", position: "Tax Associate",
    roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1,
  });
  check("IDS", "the next person can be invited after the restart", 200, invited.status, String(invited.json?.error || ""));
  const newId = invited.json?.account?.id;
  // Both rows name the id FIRST: when the invitation fails, newId is undefined, and "undefined !== 9"
  // and "0 >= 0" are true — the pair passed while nothing had happened.
  check("IDS", "  ...and does NOT get the departed member's id", true, Number.isInteger(newId) && newId !== 9, `id ${newId}`);
  check("IDS", "  ...the persisted mark is at least that id", true,
    Number.isInteger(newId) && Number(readStore("account-sequence.json")?.highWater || 0) >= newId,
    `highWater ${readStore("account-sequence.json")?.highWater}, id ${newId}`);
  // End to end: the newcomer signs in and must see none of the departed account's history.
  const link = await call(adminCookie, "POST", `/integrations/odoo/accounts/${newId}/invite-link`, {});
  const token = (() => { try { return new URL(link.json?.inviteLink).searchParams.get("invite"); } catch { return null; } })();
  check("IDS", "  ...an invite link is issued for them", true, Boolean(token), `status ${link.status}`);
  if (token) {
    const complete = await fetch(`${BASE}/integrations/odoo/invites/${token}/complete`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PW, confirmation: PW }),
    });
    check("IDS", "  ...they can complete it", 200, complete.status);
    const newcomer = await signIn("newcomer@sir.example.test");
    const feed = await call(newcomer, "GET", "/integrations/odoo/audit-log?limit=300");
    check("IDS", "  ...and inherit NO history from the deleted account", false,
      messagesOf(feed).includes("row written by the account that gets deleted"), `${messagesOf(feed).length} entries`);
  }
}

// ── CLOCK: a new account named for somebody with history reads none of it ───────────────────────
// The name fallback means "rows written since this account took this name", so an account created with a
// name somebody else used to carry must start its clock at CREATION. The stated cost of the fallback
// bounded only the rename route; an invitation is the other way to take a name, and by now account 6 has
// given "SIR ops" up, so the name is free and its history is ninety minutes old.
{
  const invited = await call(adminCookie, "POST", "/integrations/odoo/invites", {
    name: "SIR ops", email: "second.ops@sir.example.test", role: "Tax Associate", position: "Tax Associate",
    roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1,
  });
  check("CLOCK", "an account can be created carrying a name that has history", 200, invited.status, String(invited.json?.error || ""));
  const newId = invited.json?.account?.id;
  check("CLOCK", "  ...and the STORED row is stamped at creation", true,
    Boolean((readStore("accounts.json") || []).find((a) => a.id === newId)?.nameChangedAt), `id ${newId}`);
  const link = await call(adminCookie, "POST", `/integrations/odoo/accounts/${newId}/invite-link`, {});
  const token = (() => { try { return new URL(link.json?.inviteLink).searchParams.get("invite"); } catch { return null; } })();
  check("CLOCK", "  ...an invite link is issued for them", true, Boolean(token), `status ${link.status}`);
  if (token) {
    const complete = await fetch(`${BASE}/integrations/odoo/invites/${token}/complete`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PW, confirmation: PW }),
    });
    check("CLOCK", "  ...they can complete it", 200, complete.status);
    const cookie = await signIn("second.ops@sir.example.test");
    const feed = await call(cookie, "GET", "/integrations/odoo/audit-log?limit=300");
    check("CLOCK", "  ...and read NONE of the earlier holder's rows", false,
      messagesOf(feed).includes("legacy row written by ops"), `${messagesOf(feed).length} entries`);
    check("CLOCK", "  ...while the count discloses that something was withheld", true,
      Number(feed.json?.withheldBecause?.unattributed || 0) >= 1, `unattributed=${feed.json?.withheldBecause?.unattributed}`);
  }
}

// ── SEQUENCE: losing the mark is an error, not a fresh start ────────────────────────────────────
// The mark is the whole of the id guarantee, and a reissued id now inherits the departed holder's rows
// BY ID — strictly worse than before it existed, because an id-addressed row needs no name to match. A
// backup restore that misses one file, or a tidy-up of the data directory, reaches this state.
{
  fs.rmSync(path.join(DATA_DIR, "account-sequence.json"), { force: true });
  await boot("after losing the sequence file");
  adminCookie = await signIn(ADMIN_EMAIL);
  const body = { name: "SIR after loss", email: "afterloss@sir.example.test", role: "Tax Associate",
    position: "Tax Associate", roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1 };
  const refused = await call(adminCookie, "POST", "/integrations/odoo/invites", body);
  check("SEQUENCE", "an invitation is REFUSED while the mark is missing", 500, refused.status, String(refused.json?.error || ""));
  check("SEQUENCE", "  ...and nothing was created", false,
    (readStore("accounts.json") || []).some((a) => a.email === body.email));
  check("SEQUENCE", "  ...and the boot said so, by name", true, /\[account-sequence\] MISSING/.test(logs),
    (logs.match(/\[account-sequence\][^\n]*/g) || ["no line"])[0]);
  const floor = (readStore("accounts.json") || []).reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
  await boot("with ACCOUNT_SEQUENCE_INIT=1", { ACCOUNT_SEQUENCE_INIT: "1" });
  adminCookie = await signIn(ADMIN_EMAIL);
  check("SEQUENCE", "the one-time initialisation writes the mark at the derived floor", true,
    Number(readStore("account-sequence.json")?.highWater || 0) >= floor,
    `highWater ${readStore("account-sequence.json")?.highWater}, floor ${floor}`);
  const allowed = await call(adminCookie, "POST", "/integrations/odoo/invites", body);
  check("SEQUENCE", "  ...and creation resumes", 200, allowed.status, String(allowed.json?.error || ""));
  check("SEQUENCE", "  ...above every surviving id", true, Number(allowed.json?.account?.id) > floor, `id ${allowed.json?.account?.id}`);
  // THE LEDGER TERM, measured on its own. Take the account that was just created OUT of the store, as a
  // restore from a backup older than the deletion would, and lose the mark again. The store now has no
  // memory of that id at all; only the invitation record in the ledger does, and the floor must still
  // clear it. Without this row the ledger half of Math.max is code nothing exercises.
  const issuedId = Number(allowed.json?.account?.id);
  writeStore("accounts.json", (readStore("accounts.json") || []).filter((a) => Number(a.id) !== issuedId));
  fs.rmSync(path.join(DATA_DIR, "account-sequence.json"), { force: true });
  await boot("an account store older than the ledger", { ACCOUNT_SEQUENCE_INIT: "1" });
  check("SEQUENCE", "the floor clears an id only the LEDGER remembers", true,
    Number(readStore("account-sequence.json")?.highWater || 0) >= issuedId,
    `highWater ${readStore("account-sequence.json")?.highWater}, id missing from the store: ${issuedId}`);
  check("SEQUENCE", "  ...and the store really has lost it (so the row is not passing on the store)", false,
    (readStore("accounts.json") || []).some((a) => Number(a.id) === issuedId));
  // A RESTORED BACKUP WHOSE MARK IS HIGHER THAN ANY SURVIVING ACCOUNT — the case the mark exists for.
  // The next id must come from the mark, not from the accounts, and nothing may write the mark back down.
  const restoredMark = 500;
  writeStore("account-sequence.json", { highWater: restoredMark });
  await boot("a restored mark above every account");
  adminCookie = await signIn(ADMIN_EMAIL);
  const afterRestore = await call(adminCookie, "POST", "/integrations/odoo/invites",
    { ...body, email: "afterrestore@sir.example.test", name: "SIR after restore" });
  check("SEQUENCE", "an id above a restored mark is issued", restoredMark + 1, afterRestore.json?.account?.id ?? "none",
    String(afterRestore.json?.error || ""));
  check("SEQUENCE", "  ...and the mark never moves backwards", true,
    Number(readStore("account-sequence.json")?.highWater || 0) >= restoredMark + 1,
    `highWater ${readStore("account-sequence.json")?.highWater}`);
}

// ── ADMIN: the restart restores an Administrator, not the label ─────────────────────────────────
{
  // Demote the Administrator exactly as the audit's scenario does: the template alone.
  const stored = readStore("accounts.json");
  const target = stored.find((a) => a.id === 1);
  target.roleKey = "ceo"; target.roleTemplateKey = "company_ceo";
  writeStore("accounts.json", stored);
  await boot("restart with ADMIN_EMAIL", { ADMIN_EMAIL, ADMIN_PASSWORD: PW });
  const cookie = await signIn(ADMIN_EMAIL);
  const me = await call(cookie, "GET", "/integrations/odoo/me");
  const caps = me.json?.account?.resolvedCapabilities || [];
  check("ADMIN", "the restart restores roleKey admin", "admin", me.json?.account?.roleKey ?? "none");
  check("ADMIN", "  ...and the role TEMPLATE, which is what capabilities read", "administrator", readStore("accounts.json").find((a) => a.id === 1)?.roleTemplateKey ?? "none");
  // "Every capability" is the tree's own vocabulary, not a number copied from one release: the role split
  // added receiveApprovalNotices (38 -> 39), and a pinned 38 read that as a regression.
  // Round 7 retires seven names from that vocabulary, so the count follows the tree without a new pin.
  const { CAPABILITY_KEYS } = await import(pathToFileURL(path.join(APP, "shared", "company-role-model.mjs")).href);
  const missingCaps = CAPABILITY_KEYS.filter((k) => !caps.includes(k));
  check("ADMIN", `  ...so it holds every capability (all ${CAPABILITY_KEYS.length} of the tree's vocabulary)`, `${CAPABILITY_KEYS.length} of ${CAPABILITY_KEYS.length}`,
    `${CAPABILITY_KEYS.length - missingCaps.length} of ${CAPABILITY_KEYS.length}`, missingCaps.length ? "missing: " + missingCaps.join(",") : "");
  check("ADMIN", "  ...including resetPassword", true, caps.includes("resetPassword"));
  const reset = await call(cookie, "POST", "/integrations/odoo/accounts/8/reset-password-link");
  check("ADMIN", "  ...and reset-password actually works, not 403", 200, reset.status, String(reset.json?.error || ""));
  check("ADMIN", "  ...and the log says what it restored", true, /restored .*roleTemplateKey/.test(logs), logs.split("\n").filter((l) => /Ensured bootstrap admin/.test(l))[0] || "no line");
}

// ── STORE: the same shape, swept across every id this run persisted ─────────────────────────────
// F1 was one site; the CLASS is "a value that defaults to absent, survives an integer test as 0, and is
// then STORED". A source sweep found one other instance of the shape (the CRM assignment ids), bounded
// because it is resolved to an account immediately rather than written down. This is the executable half:
// after a run that invites, deletes, renames, mentions and restarts, no persisted id field may be 0 —
// and the rows say how many ids they actually looked at, so "none" cannot mean "no such field".
{
  const zeros = (rows, field) => (rows || []).filter((row) => row[field] === 0).length;
  const populated = (rows, field) => (rows || []).filter((row) => Number.isInteger(row[field])).length;
  const ledger = readStore("audit-log.json"); const tray = readStore("notifications.json"); const store = readStore("accounts.json");
  check("STORE", "no ledger row is attributed to account 0", 0, zeros(ledger, "actorAccountId"),
    `${populated(ledger, "actorAccountId")} of ${(ledger || []).length} rows carry an actor id`);
  check("STORE", "  ...and the sweep was looking at real ids", true, populated(ledger, "actorAccountId") > 0);
  check("STORE", "no tray row is addressed to account 0", 0, zeros(tray, "targetAccountId"),
    `${populated(tray, "targetAccountId")} of ${(tray || []).length} rows carry a target id`);
  check("STORE", "  ...and the sweep was looking at real ids", true, populated(tray, "targetAccountId") > 0);
  check("STORE", "no account carries id 0", 0, zeros(store, "id"), `${(store || []).length} accounts`);
  // The load path repairs every field, and its taskId/projectId tests are Number.isFinite(Number(x)) —
  // the same shape F1 fixed two lines below them. A null taskId reads back as 0, and 0 is a task nobody
  // has. These rows start red on the tree that fixed F1, which is the point of a sweep.
  check("STORE", "no tray row carries taskId 0", 0, zeros(tray, "taskId"),
    `${populated(tray, "taskId")} of ${(tray || []).length} rows carry a task id`);
  check("STORE", "no tray row carries projectId 0", 0, zeros(tray, "projectId"));
  check("STORE", "the sweep detects a planted 0 (control)", 1, zeros([{ actorAccountId: 0 }], "actorAccountId"));
}

const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.cls, 7)} ${pad(r.name, 62)} want=${pad(r.want, 8)} got=${pad(r.got, 8)} ${r.note}`); }
const byClass = {}; for (const r of rows) { byClass[r.cls] = byClass[r.cls] || [0, 0]; byClass[r.cls][1]++; if (r.ok) byClass[r.cls][0]++; }
console.log(`\n${pass}/${rows.length} passed  ${Object.entries(byClass).map(([k, [a, b]]) => `${k} ${a}/${b}`).join("  ")}  (APP=${APP})`);
if (process.env.SIR_OUT) fs.writeFileSync(process.env.SIR_OUT, JSON.stringify(rows, null, 1));
finish(pass === rows.length ? 0 : 1);
} catch (e) { console.error("COULD NOT LOOK:", e?.stack || e); finish(2); }
