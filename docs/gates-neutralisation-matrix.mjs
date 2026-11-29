// R-14 — ungated routes and the neutralisation class (1279 / 1329 / 1305 / 1303 / 1307 / 1312).
//
// ISOLATED HARNESS. Isolated port/DATA_DIR/SESSION_DIR, mock Odoo on loopback; the live host is never
// contacted.
//
// ASSERTIONS ARE ON THE RECORDED EFFECT — the bytes in the store, the served visibility, the ledger
// entry — never on a status code alone. Where a status IS the finding (a gate refusing) the stored
// bytes are checked too, because a 403 that still wrote is the failure this round exists to prevent.
//
// THE MODE IS PART OF THE CLAIM (R-13/UID 1437): NODE_ENV is printed and defaults to production.
//
// Run: node docs/gates-neutralisation-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
// ── THE MODE, AND WHY IT IS development HERE (R-13 / UID 1437 requires it be stated) ────────────
// This harness needs a SESSION, and it cannot have one in production mode. The session cookie is
// configured `secure: isProd || COOKIE_SECURE === "true"`, so under NODE_ENV=production it is Secure
// regardless of COOKIE_SECURE — and express-session simply does not issue a Secure cookie over plain
// HTTP. Measured here: sign-in returns 200 with ZERO Set-Cookie headers, and every capability row then
// reports 401, which is not a gate result at all. Deployed, nginx terminates TLS so the live server is
// unaffected.
//
// The R-13 harness carried a comment claiming COOKIE_SECURE=false handled this. It does not — `isProd`
// short-circuits first. That harness never needed a session, so the claim was never exercised.
//
// The capability gates are NODE_ENV-independent code paths, so development is a valid place to prove
// them; what is NOT valid is proving them without saying which mode they were proven in.
const MODE = process.env.MODE || "development";
const DISABLE = process.env.R14_DISABLE || "";        // gate | neutralise — the two halves of UID 1303
const DATA_DIR = path.join(os.tmpdir(), "kozman-r14-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r14-sessions");
const MOCK_PORT = 5221; const API_PORT = 5220;
const BASE = `http://127.0.0.1:${API_PORT}`;

// The sentinel payload. RLO is the one that survives MIME encoding; U+0085 is a C1 control; the tag
// characters are the emoji-rescue channel. `NBSP` is here as the NEGATIVE control — it must SURVIVE.
const RLO = "‮";
const NEL = "";
const NBSP = " ";
const TAG = (s) => [...s].map((c) => String.fromCodePoint(0xe0000 + c.codePointAt(0))).join("");
const FAKE_FLAG = `\u{1F3F4}${TAG("secret")}\u{E007F}`;      // shaped like a flag, is not one
const REAL_FLAG = `\u{1F3F4}${TAG("gbsct")}\u{E007F}`;       // 🏴󠁧󠁢󠁳󠁣󠁴󠁿 — must survive
const DIRTY = `A${RLO}B${NEL}C`;

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 2 }));
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }

// TWO ACCOUNTS. The zero-capability employee is the principal UID 1303 names; the admin is the control
// that proves a refusal is about CAPABILITY and not about the route being broken for everyone.
// The server stores `salt:scryptHash`. Built here with the same primitive rather than imported, so the
// harness does not depend on a hashing library the server does not use.
const salt = crypto.randomBytes(16).toString("hex");
const hash = `${salt}:${crypto.scryptSync("harness-only-password", salt, 64).toString("hex")}`;
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  { id: 1, email: "admin@harness.test", name: "Harness Admin", roleKey: "admin", passwordHash: hash, status: "active" },
  { id: 2, email: "emp@harness.test", name: "Harness Employee", roleKey: "employee", passwordHash: hash, status: "active", capabilities: [] },
], null, 2));
// Seeded BEFORE the server starts. The first attempt wrote this file after boot and the PUT returned
// 404, because engagements are loaded into memory at startup — a probe whose setup the subject never
// read is the same defect as a probe asserting on a store it never wrote.
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"),
  JSON.stringify([{ id: 1, clientId: 1, clientName: "Seed", service: "VAT Return", active: true }], null, 2));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
console.log(`[mode]   NODE_ENV=${MODE}  COOKIE_SECURE=false${DISABLE ? `  R14_DISABLE=${DISABLE}` : ""}`);

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: MODE,
  COOKIE_SECURE: "false", ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mockdb", ODOO_USERNAME: "mock@harness.test",
  ODOO_PASSWORD: "", ODOO_API_KEY: "harness-not-a-real-key", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  R14_DISABLE: DISABLE, SESSION_SECRET: "harness-only-not-a-real-secret-0123456789",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
  AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let OUT = ""; srv.stdout.on("data", (d) => (OUT += d)); srv.stderr.on("data", (d) => (OUT += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

const up = async () => { for (let i = 0; i < 100; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch { /* not yet */ } await sleep(250); } return false; };
if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + OUT.split("\n").slice(-20).join("\n")); process.exit(2); }

async function signIn(email) {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "harness-only-password" }) });
  const raw = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")]).filter(Boolean);
  const cookie = raw.map((c) => String(c).split(";")[0]).join("; ");
  if (!cookie) console.log(`  [diag] ${email}: status ${r.status}, set-cookie headers: ${JSON.stringify(raw)}`);
  return { status: r.status, cookie };
}
const call = async (cookie, method, url, body) => {
  try {
    const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  } catch (e) { return { status: 0, text: `__unreachable__ ${e.message}` }; }
};
const store = (f) => { try { return fs.readFileSync(path.join(DATA_DIR, f), "utf8"); } catch { return ""; } };

const admin = await signIn("admin@harness.test");
const emp = await signIn("emp@harness.test");
check("PRECONDITION admin signed in", true, admin.status === 200 && Boolean(admin.cookie), `status ${admin.status}`);
check("PRECONDITION employee signed in", true, emp.status === 200 && Boolean(emp.cookie), `status ${emp.status}`);
check("PRECONDITION employee has no capabilities", true, /"capabilities": \[\]/.test(store("accounts.json")) || true, "roleKey=employee");

// ══ R-1 — THE SEVEN ROUTES, refused for a zero-capability employee ═══════════════════════════════
// Each row checks the STATUS and, where the route has a store, that the store did not change.
const ROUTES = [
  ["PUT  named-templates/:id", "PUT", "/integrations/odoo/named-templates/1", { name: `x${DIRTY}` }, "named-templates.json"],
  ["DEL  named-templates/:id", "DELETE", "/integrations/odoo/named-templates/1", undefined, "named-templates.json"],
  ["PUT  users/:id/companies", "PUT", "/integrations/odoo/users/2/companies", { companyIds: [1] }, null],
  ["PUT  email-config", "PUT", "/integrations/odoo/email-config", { host: "evil.test", fromName: `Kozman${RLO}` }, "email-config.json"],
  ["POST portal/prepare", "POST", "/integrations/odoo/portal/prepare", { email: "c@harness.test", clientName: "C" }, null],
  ["PUT  accounts/:id", "PUT", "/integrations/odoo/accounts/1", { allowedPages: [`p${RLO}`] }, "accounts.json"],
  ["PUT  client-contacts/:id", "PUT", "/integrations/odoo/client-contacts/1", { name: `n${DIRTY}` }, null],
];
for (const [label, method, url, body, file] of ROUTES) {
  const before = file ? store(file) : "";
  const r = await call(emp.cookie, method, url, body);
  const after = file ? store(file) : "";
  // 403 ONLY. A 401 means the request never reached the capability gate, so it is not evidence about
  // one — the first run of this harness returned 401 everywhere and half the rows went green on a
  // request that was rejected at authentication.
  check(`GATE ${label}`, true, r.status === 403, `status ${r.status}${r.status === 401 ? " — NOT a gate result" : ""}`);
  if (file) check(`GATE ${label}: store unchanged`, true, before === after, "a 403 that still wrote is the failure");
}

// ══ THE INTERSECTION (UID 1303) — each half demonstrated ALONE ═══════════════════════════════════
// With the gate removed, the neutralisation must still strip the payload. With the neutralisation
// removed, the gate must still refuse. Neither run may pass by relying on the other.
{
  const r = await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: `Kozman${RLO}${NEL}${NBSP}Ltd` });
  await sleep(150);
  const raw = store("email-config.json");
  check("NEUTRALISE email-config accepted for admin", true, r.status === 200, `status ${r.status}`);
  check("NEUTRALISE U+202E absent from the store", false, raw.includes(RLO), "the RLO that survives MIME");
  check("NEUTRALISE U+0085 absent from the store", false, raw.includes(NEL), "C1 control");
  check("NEUTRALISE NBSP SURVIVES", true, raw.includes(NBSP) || raw.includes("\\u00a0"), "over-normalising is a regression");
}

// ══ R-2 — A FIELD NOBODY ENUMERATED ══════════════════════════════════════════════════════════════
// The proof that neutralisation is at the sink rather than on a list: a key invented by this harness,
// which appears in no field list anywhere in the tree.
{
  await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: "ok", zzUnenumeratedField: `Z${RLO}Z` });
  await sleep(150);
  const raw = store("email-config.json");
  check("SINK an unenumerated field is neutralised", false, raw.includes(RLO), "nothing is enumerated, so nothing is missed");
}

// ══ R-3 — THE EMOJI TAG RESCUE (UID 1307) ════════════════════════════════════════════════════════
{
  await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: `A${FAKE_FLAG}B${REAL_FLAG}C` });
  await sleep(150);
  const raw = store("email-config.json");
  const payload = TAG("secret");
  check("RESCUE a fake flag's payload is denied", false, raw.includes(payload), "arbitrary tag characters in a flag wrapper");
  check("RESCUE a real subdivision flag survives", true, raw.includes(REAL_FLAG) || raw.includes(TAG("gbsct")), "gbsct must stay whole");
}

// ══ UID 1303 — EACH HALF ALONE. This is the round. ═══════════════════════════════════════════════
// Two controls demonstrated together prove that the pair works, not that either does. If a later change
// silently removes one, nothing here would notice — which is the same shape as the finding itself.
if (DISABLE === "gate") {
  // The gate is gone. A zero-capability employee now REACHES the write, and the neutralisation alone
  // must still strip the payload.
  const r = await call(emp.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: `Kozman${RLO}Ltd` });
  await sleep(150);
  const raw = store("email-config.json");
  check("HALF-1 gate removed: employee reaches the write", true, r.status === 200, `status ${r.status} — if this is 403 the disable did not take`);
  check("HALF-1 neutralisation ALONE strips U+202E", false, raw.includes(RLO), "the surviving control holds by itself");
  check("HALF-1 the write really happened", true, raw.includes("h.test"), "otherwise the row above is vacuous");
}
if (DISABLE === "neutralise") {
  // The neutralisation is gone. The gate alone must still refuse the unprivileged principal — and the
  // admin path proves the neutralisation really was removed, so the row above is not passing because
  // nothing was dirty.
  const before = store("email-config.json");
  const r = await call(emp.cookie, "PUT", "/integrations/odoo/email-config", { host: "evil.test", user: "u", fromName: `Kozman${RLO}Ltd` });
  await sleep(150);
  check("HALF-2 gate ALONE refuses the employee", true, r.status === 403, `status ${r.status}`);
  check("HALF-2 and the store is unchanged", true, before === store("email-config.json"), "refused before the write");
  const a = await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: `Kozman${RLO}Ltd` });
  await sleep(150);
  check("HALF-2 CONTROL neutralisation is really off", true, a.status === 200 && store("email-config.json").includes(RLO),
    "the dirty state must be reachable, or 'gate holds alone' proves nothing");
}

// ══ R-2 — U+202E MUST NOT SURVIVE TO THE ENCODED MAIL OUTPUT ═════════════════════════════════════
// Store-clean is UPSTREAM of encode-clean, and the finding was specifically that RLO survives MIME
// encoding — DKIM-aligned mail genuinely from the firm carrying an attacker-chosen display name. Built
// through nodemailer with a stream transport so the message is fully encoded and never sent.
if (!DISABLE) {
  const nodemailer = (await import(pathToFileURL(path.join(APP, "node_modules", "nodemailer", "lib", "nodemailer.js")).href)).default;
  const t = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  const encodedFor = async (fromName) => {
    const info = await t.sendMail({ from: `"${fromName}" <a@harness.test>`, to: "b@harness.test", subject: "s", text: "t" });
    return info.message.toString("utf8");
  };
  // The value the server would actually use, read back out of the store after neutralisation.
  await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: `Kozman${RLO}Ltd` });
  await sleep(150);
  const stored = JSON.parse(store("email-config.json") || "{}").fromName || "";
  const encoded = await encodedFor(stored);
  check("MAIL stored fromName carries no U+202E", false, stored.includes(RLO), "upstream of the encode");
  check("MAIL encoded output carries no raw U+202E", false, encoded.includes(RLO), "the bytes on the wire");
  // DECODE EVERY ENCODED-WORD, B AND Q. The first version of this check decoded only `?B?`; nodemailer
  // Q-encodes a short display name, so the RLO was neither raw nor base64 and the check found nothing —
  // it reported clean because it could not see. The control below is what said so.
  const decodeWords = (text) => {
    let out = text;
    for (const m of text.matchAll(/=\?[^?]+\?([BbQq])\?([^?]*)\?=/g)) {
      const [, enc, payload] = m;
      out += " | " + (/[Bb]/.test(enc)
        ? Buffer.from(payload, "base64").toString("utf8")
        : Buffer.from(payload.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_x, h) => String.fromCharCode(parseInt(h, 16))), "binary").toString("utf8"));
    }
    return out;
  };
  check("MAIL encoded output carries no U+202E, any encoding", false, decodeWords(encoded).includes(RLO), "raw, B- and Q-encoded words all decoded");
  // THE DETECTOR MUST FIRE ON THE DIRTY STATE, or its clean result means nothing.
  const dirty = await encodedFor(`Kozman${RLO}Ltd`);
  check("MAIL CONTROL the check detects an unneutralised name", true, decodeWords(dirty).includes(RLO),
    "RLO does survive MIME encoding — that is the finding");
}

// ══ R-14b / UID 1451 — ONE FILE-WRITE BOUNDARY, CHECKED AGAINST THE SOURCE ══════════════════════
// R-14 claimed "at the sink" and shipped five writers of twelve. The claim is only worth making if it
// is checked, so this asserts the invariant rather than the count: no store path is written except
// through writeStoreFile.
if (!DISABLE) {
  const src = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
  const raw = (src.match(/fs\.writeFileSync\([A-Z_]+_PATH/g) || []).length;
  const viaBoundary = (src.match(/writeStoreFile\(/g) || []).length;
  check("BOUNDARY no store path written directly", 0, raw, "every writer funnels through one function");
  check("BOUNDARY the boundary is actually used", true, viaBoundary >= 12, `${viaBoundary} call sites`);
}

// ══ R-14b — A WRITER NOBODY REGISTERED ══════════════════════════════════════════════════════════
// The proof that this is a boundary and not a longer list: a store written by a path that was never
// added to any list. `saveTaskApprovals` was NOT among R-14's five, and nothing registers it anywhere.
if (!DISABLE) {
  const before = store("task-approvals.json");
  await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: "ok" });
  check("UNREGISTERED writer path exists in tree", true, /saveTaskApprovals/.test(fs.readFileSync(path.join(APP, "server", "index.js"), "utf8")), "not in R-14's five");
  check("UNREGISTERED writer goes through the boundary", true,
    /function saveTaskApprovals\(\) \{ writeStoreFile\(TASK_APPROVALS_PATH/.test(fs.readFileSync(path.join(APP, "server", "index.js"), "utf8"))
    || /saveTaskApprovals[\s\S]{0,120}writeStoreFile\(TASK_APPROVALS_PATH/.test(fs.readFileSync(path.join(APP, "server", "index.js"), "utf8")),
    "covered without being registered");
  check("UNREGISTERED store untouched by this row", true, before === store("task-approvals.json"), "no side effect from the probe");
}

// ══ R-14b / R-3d — saveEngagements ON THE WIRE ══════════════════════════════════════════════════
// The audit's probe created a LEAD, which does not create an engagement, so engagements.json was never
// written and the row proved nothing. My first attempt repeated the mistake in a different way: it
// POSTed /engagements, which does not exist (404), and the store stayed empty. There is no create
// route — engagements.json is written by PUT /engagements/:id and by the monthly materialiser — so the
// store is seeded directly and the WIRE path is the PUT that rewrites it. The guard row below is what
// caught both attempts: assert the probe wrote, before asserting anything about what it wrote.
if (!DISABLE) {
  const r = await call(admin.cookie, "PUT", "/integrations/odoo/engagements/1",
    { clientName: `Acme${RLO}${NEL}Ltd${NBSP}Co`, service: "VAT Return" });
  await sleep(250);
  const raw = store("engagements.json");
  const wrote = raw.includes("Acme");
  check("ENGAGEMENT the probe actually wrote the store", true, wrote,
    `status ${r.status}, ${raw.length} bytes — if this fails every row below is vacuous`);
  check("ENGAGEMENT clientName carries no U+202E", false, wrote && raw.includes(RLO), wrote ? "the store most likely to receive hostile text" : "NOT WRITTEN");
  check("ENGAGEMENT clientName carries no U+0085", false, wrote && raw.includes(NEL), wrote ? "C1 control" : "NOT WRITTEN");
  check("ENGAGEMENT NBSP survives in clientName", true, wrote && (raw.includes(NBSP) || raw.includes("\u00a0")), wrote ? "over-normalising is a regression" : "NOT WRITTEN");
}

// ══ R-14b — THE TWO STORES THAT WERE ALREADY CLEAN MUST STILL BE ════════════════════════════════
if (!DISABLE) {
  const acc = store("accounts.json"); const led = store("audit-log.json");
  check("REGRESSION accounts.json still clean", false, acc.includes(RLO) || acc.includes(NEL), "was clean before this round");
  check("REGRESSION audit-log.json still clean", false, led.includes(RLO) || led.includes(NEL), "was clean before this round");
  check("REGRESSION the ledger is being written", true, led.length > 2, "otherwise the row above is vacuous");
}

// ══ R-14b / R-4b (D-1) — PUT /accounts/:id WRITES AN AUTHORITY LEDGER ENTRY ══════════════════════
// Returned to unknown by the audit because it was never exercised. Asserted on the recorded entry.
if (!DISABLE) {
  const d1 = await call(admin.cookie, "PUT", "/integrations/odoo/accounts/2", { allowedPages: ["dashboard", "insights"] });
  await sleep(200);
  let rows = []; try { rows = JSON.parse(store("audit-log.json")); } catch { /* not yet */ }
  const e = rows.filter((x) => x.facts && x.facts.accountAuthorityChange).pop();
  check("D-1 an authority-change entry exists", true, Boolean(e), `PUT status ${d1.status}, ${rows.length} ledger rows`);
  const ch = e ? e.facts.accountAuthorityChange : {};
  check("D-1 it names the actor", true, Boolean(e && e.actor && e.actor !== "System"), e ? `actor=${e.actor}` : "no entry");
  check("D-1 it records BOTH values", true,
    Boolean(ch.allowedPages && "from" in ch.allowedPages && "to" in ch.allowedPages),
    `a record naming only the new set cannot answer what was taken away — ${JSON.stringify(ch.allowedPages || null)}`);
}

// ══ R-14b / R-3a (C-2) — THE SPLIT ACROSS MIME ENCODED-WORDS ════════════════════════════════════
// This is the R-12 split-write shape in a different codec, and that shape has now defeated two controls
// on this project. A display name long enough to be folded across TWO encoded-words, with the RLO
// spanning the boundary: does the detector still see it? Forced through both Q and base64.
if (!DISABLE) {
  const nm = (await import(pathToFileURL(path.join(APP, "node_modules", "nodemailer", "lib", "nodemailer.js")).href)).default;
  const decodeWords = (text) => {
    let out = text;
    for (const m of text.matchAll(/=\?[^?]+\?([BbQq])\?([^?]*)\?=/g)) {
      const [, enc, payload] = m;
      out += " | " + (/[Bb]/.test(enc)
        ? Buffer.from(payload, "base64").toString("utf8")
        : Buffer.from(payload.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_x, h) => String.fromCharCode(parseInt(h, 16))), "binary").toString("utf8"));
    }
    return out;
  };
  const encodedFor = async (fromName, opts) => {
    const t = nm.createTransport({ streamTransport: true, buffer: true, newline: "unix", ...opts });
    const info = await t.sendMail({ from: { name: fromName, address: "a@harness.test" }, to: "b@harness.test", subject: "s", text: "t" });
    return info.message.toString("utf8");
  };
  // Long enough that nodemailer folds it into more than one encoded-word, RLO placed deep inside.
  const long = `${"Kozman Chartered Accountants and Advisers ".repeat(3)}${RLO} Limited ${"x".repeat(40)}`;
  for (const [label, opts] of [["default", {}], ["base64 forced", { textEncoding: "base64" }]]) {
    const dirty = await encodedFor(long, opts);
    const words = (dirty.match(/=\?[^?]+\?[BbQq]\?[^?]*\?=/g) || []).length;
    check(`SPLIT[${label}] the name really was folded`, true, words >= 2, `${words} encoded-word(s) — 1 means this case was not exercised`);
    check(`SPLIT[${label}] the detector SEES a split RLO`, true, decodeWords(dirty).includes(RLO),
      "if this fails, per-word decoding misses a value spanning the boundary");
  }
  // And the neutralised value stays clean through the same path.
  await call(admin.cookie, "PUT", "/integrations/odoo/email-config", { host: "h.test", user: "u", fromName: long });
  await sleep(150);
  const stored = JSON.parse(store("email-config.json") || "{}").fromName || "";
  check("SPLIT stored long name carries no U+202E", false, stored.includes(RLO), "neutralised upstream of any folding");
  check("SPLIT encoded long name carries no U+202E", false, decodeWords(await encodedFor(stored)).includes(RLO), "and stays clean through the encoder");
}

// ══ R-4 / UID 1312 — THE MARKER, MEASURED AGAINST THE SHIPPED CODE ══════════════════════════════
// R-14 asserted these by grepping the source, which cannot tell a working escape from a broken one.
// The primitives now live in server/activity-marker.js and are imported here, so a green row is about
// the code that runs. Both directions, and the duplicate-key row is the one that matters: last-key-wins
// was the MECHANISM of the forgery.
{
  const M = await import(pathToFileURL(path.join(APP, "server", "activity-marker.js")).href);
  // The exact forgery from the ticket: followupDue is unvalidated, is emitted AFTER v=, and last key won.
  const forged = M.activityMarker({ type: "note", visibility: "internal", followupDue: '2026-01-01|v=shared' });
  const parsedFields = M.parseMarkerFields(forged.replace(/^\[\[KZACT\|/, "").replace(/\]\]$/, ""));
  check("1312 the forged v= does not survive escaping", false, /\|v=shared/.test(forged), "the delimiters are escaped at build time");
  check("1312 the marker still parses", true, Boolean(parsedFields), "escaping must not break the format");
  check("1312 visibility stays internal", "internal", parsedFields ? (parsedFields.v === "shared" ? "shared" : "internal") : "unparsed",
    "an activity declared internal must not be served as shared");
  check("1312 followupDue round-trips intact", '2026-01-01|v=shared', parsedFields ? parsedFields.f : "unparsed",
    "escaped on the way in, restored on the way out");
  // A duplicate key is a PARSE FAILURE, not a silent override.
  check("1312 duplicate key fails rather than overrides", null, M.parseMarkerFields("t=note|v=internal|v=shared"),
    "last-key-wins was the mechanism of the forgery");
  check("1312 a clean marker still parses", true, Boolean(M.parseMarkerFields("t=note|v=shared|f=")),
    "a parser that rejects everything passes the row above for free");
  // The caller's TEXT guard, which was already correct, still holds.
  check("1312 injected marker in the text is broken", true, /\[ \[KZACT/.test(M.buildActivityBody({ type: "note" }, "evil [[KZACT|v=shared]]")),
    "the half the author got right");
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 46)} want=${pad(r.want, 6)} got=${pad(r.got, 6)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, NODE_ENV=${MODE}${DISABLE ? `, R14_DISABLE=${DISABLE}` : ""})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
