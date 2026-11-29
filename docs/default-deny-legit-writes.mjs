// DEFAULT-DENY ON WRITES — THE POSITIVE DRIVE. Does the backstop still let the legitimate writes through?
//
// The write backstop in staffScopeDeny (server/index.js) now applies to EVERY caller except a firm-wide
// account: scoped staff, clients, and callers with NO account at all (public paths skip requireAccount, so
// nobody on them has one — a signed-in member of staff included). A backstop that refuses sign-in locks out
// everyone, the operator included. docs/default-deny-writes-matrix.mjs proves the backstop REFUSES what it
// should; this file proves it does NOT refuse the writes the signed-out and the clients legitimately make.
//
// Each flow runs end to end, as the real person would run it, and is judged on its EFFECT:
//   1. SIGN-IN          the Administrator, a staff_basic and a client sign in; /me then returns that email
//   2. INVITE           the Administrator invites a new staff_basic (company 1); a local SMTP sink receives
//                       exactly one mail to that address carrying ?invite=<token>; anonymous GET /invites/<t>
//                       and POST /invites/<t>/complete succeed; the STORE shows the account active with
//                       inviteUsedAt set; the invitee signs in with the chosen password and /me shows them
//   3. FORGOT-PASSWORD  anonymous POST /password-reset/request -> the generic 200; the sink receives a mail
//                       to that address carrying ?reset=<token>; the STORE holds sha256(token) as
//                       passwordResetTokenHash on that account
//   4. RESET            anonymous POST /password-reset/complete with that token and a strong password -> 200;
//                       the STORE shows a new hash and the reset fields cleared; the OLD password now 401s
//                       and the NEW one signs in
//   5. CLIENT WRITES    every write CLIENT_ALLOWED_ROUTES admits, on the client's own collection task, judged
//                       on what the stateful loopback Odoo recorded: message (message_post on that task),
//                       attachment (ir.attachment create on that task), submit-completion (a source:"client"
//                       entry in task-approvals.json and the submission note in Odoo), then sign-out (session
//                       live before, 200, dead after).
//                       DELETE /attachments/:id of the client's own document is on the list, but with the LIVE
//                       roles two LATER layers refuse it on the base as well: the UID 1722 feature gate
//                       (viewProjects; its portal exemption covers only the three POSTs) and the route's own
//                       authority (assignEmployees). So it gets two rows: with the live roles it must pass the
//                       backstop and be refused by its OWN gate (403 CAPABILITY_DISABLED, nothing archived —
//                       a row that EXPECTS that refusal, so a product change to it forces this record to
//                       change); and for a client granted exactly those two capabilities (no live role holds
//                       them) it must land: an ARCHIVE, ir.attachment write res_id 0, with the task still
//                       open — the handler never unlinks
//   6. STAFF SIGN-OUT   the same, for staff_basic (on the session its NEW password opened)
//   7. PREFLIGHT        the browser OPTIONS before a JSON POST is answered 204 with POST allowed (OPTIONS is a
//                       read method; every other method is a write since the verb round)
//   and, as context, that no response in the drive carried code SCOPE_FORBIDDEN_WRITE.
//
// Every row is built so a refusal anywhere upstream turns it red: "after sign-out /me is 401" is graded
// together with "/me was 200 before", so a session that never existed cannot pass it; an effect row reads
// the store, the sink or the Odoo call log, never the response alone.
//
// GRADING:
//   - every flow runs on the FIX and on the BASE (no write backstop). Every row must pass on BOTH: this is a
//     no-regression drive, so a row red on the base means the FIXTURE is wrong, not that the fix is right
//   - effects, not statuses: the store on disk, the mail the sink captured, the calls Odoo received
//   - the drive can fail: DDL_MUTANT=lockout (the write check also refuses callers with no account) and
//     DDL_MUTANT=clients (the write check refuses every client write) edit the FIX copy at one exact anchor
//     in staffScopeDeny; each must turn exactly its predicted rows red (predictions are in the round record)
//
// Isolation: the server is booted from a COPY of the tree it is given (server/, shared/, package*.json,
// node_modules junctioned), against a temp DATA_DIR/SESSION_DIR, a loopback Odoo mock and a loopback SMTP
// sink. Nothing leaves 127.0.0.1. Each port is proven free before use, so the server answering is ours.
//
// Run:  node docs/default-deny-legit-writes.mjs
// Env:  DDL_APP (tree under test, default this one), DDL_BASE (default D:/r44-1b-base), DDL_PORT (5760: API),
//       DDL_MOCK (5761: Odoo), DDL_SMTP (5762: mail sink), DDL_OUT (rows as JSON), DDL_SKIP_BASE=1 (fix only),
//       DDL_MUTANT=lockout|clients (mutate the FIX copy; implies fix only)
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.resolve(process.env.DDL_APP || path.join(HERE, ".."));
const BASE = path.resolve(process.env.DDL_BASE || "D:/r44-1b-base");
const PORT = Number(process.env.DDL_PORT || 5760);
const MOCK = Number(process.env.DDL_MOCK || 5761);
const SMTP = Number(process.env.DDL_SMTP || 5762);
const MUTANT = process.env.DDL_MUTANT || "";
const SKIP_BASE = process.env.DDL_SKIP_BASE === "1" || Boolean(MUTANT);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = `${ORIGIN}/integrations/odoo`;
const PW = "LegitWrites-2026!";
const INVITE_PW = "InviteChosen-2026!";
const RESET_PW = "ResetChosen-2026!x";
const RUN = crypto.randomBytes(3).toString("hex");
const EMAIL = { admin: "admin@ddl.example.test", basic: "basic@ddl.example.test", client: "client@ddl.example.test",
  granted: "client-granted@ddl.example.test", invitee: `invitee-${RUN}@ddl.example.test` };
// The LIVE role snapshot, from the FIX tree for both trees, so both run against the same roles.
const ROLES_FIXTURE = path.join(FIX, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const CR = String.fromCharCode(13), LF = String.fromCharCode(10), CRLF = CR + LF;
const TASK = 1000;
const MARKED = 8001;
// The minimum a client needs for the LATER gates to admit DELETE /attachments/:id — no live role holds it.
const DELETE_GRANT = ["viewProjects", "assignEmployees"];
const GENERIC = "If an account matches that email, a password reset link has been sent.";

// The mutants: one exact anchor in staffScopeDeny, replaced once.
const MUTANT_ANCHOR = "if (landsOnDeclaredWrite(req)) return next();";
const MUTANTS = {
  lockout: 'if (role && landsOnDeclaredWrite(req)) return next(); // DDL MUTANT lockout: no account, no write',
  clients: 'if (role !== "client" && landsOnDeclaredWrite(req)) return next(); // DDL MUTANT clients: no client write',
};
if (MUTANT && !MUTANTS[MUTANT]) { console.error(`unknown DDL_MUTANT ${MUTANT}`); process.exit(2); }

const rows = [];
const check = (tree, flow, id, name, want, got, note = "") =>
  rows.push({ tree, flow, id, name, want: String(want), got: String(got), ok: String(want) === String(got), note });

async function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

// ── the loopback SMTP sink ───────────────────────────────────────────────────────────────────────
const mail = []; // { rcpt: [..], raw }
const sink = net.createServer((sock) => {
  let buf = "", mode = "cmd", cur = null, dataLines = [];
  const say = (s) => sock.write(s + CRLF);
  say("220 ddl-sink ESMTP");
  sock.on("error", () => {});
  sock.on("data", (d) => {
    buf += d.toString("latin1");
    let i;
    while ((i = buf.indexOf(CRLF)) !== -1) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (mode === "data") {
        if (line === ".") { mail.push({ rcpt: cur?.rcpt || [], raw: dataLines.join(CRLF) }); dataLines = []; cur = null; mode = "cmd"; say("250 OK queued"); }
        else dataLines.push(line.startsWith("..") ? line.slice(1) : line);
        continue;
      }
      if (mode === "auth-plain") { mode = "cmd"; say("235 Authentication successful"); continue; }
      if (mode === "auth-login-user") { mode = "auth-login-pass"; say("334 UGFzc3dvcmQ6"); continue; }
      if (mode === "auth-login-pass") { mode = "cmd"; say("235 Authentication successful"); continue; }
      const up = line.toUpperCase();
      const words = line.trim().split(/\s+/).length;
      if (up.startsWith("EHLO")) { say("250-sink"); say("250-AUTH PLAIN LOGIN"); say("250 OK"); }
      else if (up.startsWith("HELO")) say("250 sink");
      else if (up.startsWith("AUTH PLAIN")) { if (words > 2) say("235 Authentication successful"); else { mode = "auth-plain"; say("334 "); } }
      else if (up.startsWith("AUTH LOGIN")) { if (words > 2) { mode = "auth-login-pass"; say("334 UGFzc3dvcmQ6"); } else { mode = "auth-login-user"; say("334 VXNlcm5hbWU6"); } }
      else if (up.startsWith("MAIL FROM")) { cur = { rcpt: [] }; say("250 OK"); }
      else if (up.startsWith("RCPT TO")) { const m = line.match(/<([^>]*)>/); (cur ||= { rcpt: [] }).rcpt.push(String(m ? m[1] : line.slice(8)).trim().toLowerCase()); say("250 OK"); }
      else if (up === "DATA") { mode = "data"; dataLines = []; say("354 End data with <CR><LF>.<CR><LF>"); }
      else if (up.startsWith("QUIT")) { say("221 Bye"); sock.end(); }
      else say("250 OK");
    }
  });
});
const mailTo = (addr) => mail.filter((m) => m.rcpt.includes(addr.toLowerCase()));
// Undo quoted-printable (soft breaks "=\r\n", then =XX) and read the ?<param>= value; a base64 part is
// decoded and searched too. Every occurrence (text and html part) must agree, or the result says so.
function linkToken(raw, param) {
  const unQP = (s) => s.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const re = new RegExp(`[?&]${param}=([A-Za-z0-9_.~%-]+)`, "g");
  const find = (s) => [...s.matchAll(re)].map((m) => decodeURIComponent(m[1]));
  let hits = find(unQP(raw));
  if (!hits.length) {
    for (const block of raw.split(/\r?\n\r?\n/)) {
      const b = block.replace(/\s+/g, "");
      if (b.length > 40 && /^[A-Za-z0-9+/=]+$/.test(b)) hits = hits.concat(find(unQP(Buffer.from(b, "base64").toString("utf8"))));
    }
  }
  const distinct = [...new Set(hits)];
  return distinct.length === 1 ? distinct[0] : (distinct.length ? `AMBIGUOUS(${distinct.length})` : null);
}

// ── the stateful loopback Odoo mock (shape from docs/default-deny-seven-templates.mjs) ─────────────
let odoo, odooCalls;
function freshOdoo() {
  odooCalls = [];
  odoo = {
    nextId: 20000,
    "res.company": [{ id: 1, name: "DDL Kozman" }],
    "res.users": [{ id: 101, name: "DDL Administrator", login: EMAIL.admin, active: true, share: false, company_id: [1, "DDL Kozman"], company_ids: [1], partner_id: [1101, "DDL Administrator"] }],
    "res.partner": [{ id: 501, name: "DDL Client Co", display_name: "DDL Client Co", is_company: true, commercial_partner_id: [501, "DDL Client Co"],
      company_id: [1, "DDL Kozman"], customer_rank: 1, active: true }],
    "project.project": [{ id: 900, name: "DDL Project", partner_id: [501, "DDL Client Co"], user_id: [101, "DDL Administrator"], company_id: [1, "DDL Kozman"], active: true }],
    "project.task": [{ id: TASK, name: "Collect Sales e-invoices", project_id: [900, "DDL Project"], user_ids: [101], state: "01_in_progress",
      date_deadline: "2026-10-20", priority: "0", stage_id: [2000, "Data & Documents Collection"], company_id: [1, "DDL Kozman"], active: true }],
    "project.task.type": [{ id: 2000, name: "Data & Documents Collection", project_ids: [900] }],
    "mail.message": [],
    // A seeded document on the task, so submit-completion's evidence gate is met after the client's own
    // upload has been removed again.
    "ir.attachment": [{ id: 8000, name: "seed.pdf", res_model: "project.task", res_id: TASK, mimetype: "application/pdf", description: false },
      // A document the CLIENT uploaded earlier: it carries the marker the upload route stamps
      // (clientUploadMarker(501) in server/index.js), so the DELETE rows do not depend on this run's upload.
      { id: MARKED, name: "client-earlier.pdf", res_model: "project.task", res_id: TASK, mimetype: "application/pdf", description: "[[KZUP|client:501]]" }],
  };
}
const scalar = (v) => Array.isArray(v) ? v[0] : v;
function cond(row, [field, op, want]) {
  const v = row[field], one = scalar(v);
  if (op === "=" || op === "==") return String(one) === String(want);
  if (op === "!=") return String(one) !== String(want);
  if (op === "in" || op === "not in") {
    const w = (Array.isArray(want) ? want : [want]).map(String);
    const hit = Array.isArray(v) ? v.some((x) => w.includes(String(scalar(x)))) : w.includes(String(one));
    return op === "in" ? hit : !hit;
  }
  if (String(op).includes("like")) return String(Array.isArray(v) ? v[1] ?? v[0] : v ?? "").toLowerCase().includes(String(want).replace(/%/g, "").toLowerCase());
  return true;
}
const filt = (rs, d) => !Array.isArray(d) || !d.length ? rs : rs.filter((r) => d.every((c) => !Array.isArray(c) || cond(r, c)));
const pick = (rs, f) => rs.map((r) => { if (!Array.isArray(f) || !f.length) return { ...r }; const o = { id: r.id }; for (const k of f) if (k !== "id") o[k] = r[k] ?? false; return o; });
const FIELDS = ["id", "name", "company_id", "user_id", "user_ids", "project_id", "partner_id", "stage_id", "date_deadline", "priority",
  "state", "active", "description", "res_model", "res_id", "datas", "mimetype", "body", "author_id", "date", "message_type",
  "subtype_id", "attachment_ids", "model", "parent_id", "email", "display_name", "customer_rank", "is_company",
  "commercial_partner_id", "share", "login", "company_ids", "create_uid", "message_ids", "file_size", "create_date"];
function execute(model, method, args, kwargs) {
  const rs = odoo[model] || (odoo[model] = []);
  odooCalls.push({ model, method, args, kwargs });
  if (method === "fields_get") return Object.fromEntries(FIELDS.map((k) => [k, { type: "char", string: k }]));
  if (method === "check_object_reference") return ["mail.message.subtype", args?.[1] === "mt_comment" ? 2 : 1];
  if (method === "search_read") return pick(filt(rs, args?.[0]), kwargs?.fields || args?.[1]);
  if (method === "search") return filt(rs, args?.[0]).map((r) => r.id);
  if (method === "search_count") return filt(rs, args?.[0]).length;
  if (method === "read") return pick(rs.filter((r) => (args?.[0] || []).map(Number).includes(Number(r.id))), kwargs?.fields || args?.[1]);
  if (method === "create") { const id = ++odoo.nextId; rs.push({ id, ...(args?.[0] || {}) }); return id; }
  if (method === "write") { const ids = (args?.[0] || []).map(Number); for (const r of rs.filter((x) => ids.includes(Number(x.id)))) Object.assign(r, args?.[1] || {}); return true; }
  if (method === "unlink") { const ids = new Set((args?.[0] || []).map(Number)); odoo[model] = rs.filter((r) => !ids.has(Number(r.id))); return true; }
  if (method === "message_post") return ++odoo.nextId;
  return [];
}
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let result = true, id = 1;
    try {
      const p = JSON.parse(raw || "{}"); id = p.id ?? 1; const params = p.params || {};
      if (params.service === "common") result = 2;
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        result = execute(model, method, args, kwargs);
      }
    } catch { result = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });

// ── a COPY of a tree (optionally mutated) ─────────────────────────────────────────────────────────
function treeCopy(src, label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ddl-${label.replace(/[^A-Za-z]/g, "")}-`));
  for (const rel of ["server", "shared"]) fs.cpSync(path.join(src, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), fs.realpathSync(path.join(src, "node_modules"))], { stdio: "ignore" });
  if (MUTANT && label.startsWith("FIX")) {
    const file = path.join(dir, "server", "index.js");
    const s = fs.readFileSync(file, "utf8");
    const n = s.split(MUTANT_ANCHOR).length - 1;
    if (n !== 1) throw new Error(`mutant ${MUTANT}: anchor found ${n} times`);
    fs.writeFileSync(file, s.split(MUTANT_ANCHOR).join(MUTANTS[MUTANT]));
    const now = fs.readFileSync(file, "utf8");
    if (!now.includes(MUTANTS[MUTANT]) || now.includes(MUTANT_ANCHOR)) throw new Error(`mutant ${MUTANT}: the edit did not land`);
    console.log(`[mutant ${MUTANT}] ${MUTANT_ANCHOR}  ->  ${MUTANTS[MUTANT]}`);
  }
  return dir;
}
const hashPw = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
function seedStore() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ddl-data-"));
  const data = path.join(scratch, "data"), sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const now = new Date().toISOString();
  const acct = (id, name, email, roleKey, roleTemplateKey, companyId, extra = {}) => ({
    id, name, email, role: roleKey, position: roleKey, roleKey, roleTemplateKey, companyId,
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: hashPw(PW), createdAt: now, invitedBy: "ddl", rosterListed: true, ...extra,
  });
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([
    acct(1, "DDL Administrator", EMAIL.admin, "admin", "administrator", null),
    acct(2, "DDL Staff Basic", EMAIL.basic, "employee", "staff_basic", 1),
    acct(3, "DDL Client", EMAIL.client, "client", "client", 1, { clientId: 501, portalCategories: null, rosterListed: false }),
    acct(4, "DDL Client Granted", EMAIL.granted, "client", "client", 1, { clientId: 501, portalCategories: null, rosterListed: false,
      capabilityOverrides: { allow: DELETE_GRANT, deny: [] } }),
  ], null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 4 }));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "email-config.json"), JSON.stringify({ host: "127.0.0.1", port: SMTP, secure: false,
    user: "ddl-sink", pass: "ddl-sink-pass", fromName: "DDL", fromEmail: "noreply@ddl.example.test" }, null, 1));
  return { scratch, data, sessions };
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

// ── one tree, end to end ─────────────────────────────────────────────────────────────────────────
async function drive(tree, src) {
  if (!(await portFree(PORT))) throw new Error(`port ${PORT} is held by another process — the server answering it would not be ours`);
  freshOdoo(); mail.length = 0;
  const dir = treeCopy(src, tree);
  const { scratch, data, sessions } = seedStore();
  const env = {
    ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: scratch, TMP: scratch, TEMP: scratch,
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK}/ddl`), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    APP_BASE_URL: "https://ddl.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "ddl", AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
  };
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  const stop = async () => {
    try { srv.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 800));
    try { execFileSync("cmd", ["/c", "rmdir", path.join(dir, "node_modules")], { stdio: "ignore" }); } catch {}
    try { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
  };
  let up = false;
  for (let i = 0; i < 160 && srv.exitCode === null; i += 1) {
    try { const r = await fetch(`${API}/me`); if (r.status === 401 || r.ok) { up = true; break; } } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!up || srv.exitCode !== null || /EADDRINUSE/.test(logs)) {
    await stop(); throw new Error(`${tree} server did not come up as ours on :${PORT}:${LF}${logs.split(LF).slice(-20).join(LF)}`);
  }

  try {
    const forbidden = []; // every response that carried SCOPE_FORBIDDEN_WRITE
    const call = async (cookie, method, url, body) => {
      const r = await fetch(`${API}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "" },
        body: body === undefined ? undefined : JSON.stringify(body) });
      let json = null; try { json = await r.json(); } catch {}
      if (json?.code === "SCOPE_FORBIDDEN_WRITE") forbidden.push(`${method} ${url}`);
      return { status: r.status, json, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
    };
    const signIn = async (email, password = PW) => {
      const r = await call("", "POST", "/signin", { email, password });
      return { status: r.status, cookie: r.status === 200 ? r.cookie : "", code: r.json?.code };
    };
    const meEmail = async (cookie) => { const r = await call(cookie, "GET", "/me"); return r.status === 200 ? r.json?.account?.email : `status ${r.status}`; };
    const onDisk = (email) => (readJson(path.join(data, "accounts.json")) || []).find((a) => String(a.email).toLowerCase() === email.toLowerCase()) || null;
    const code = (r) => r.json?.code || "-";

    // 1. SIGN-IN — a write by a caller with no account yet
    const who = {};
    for (const k of ["admin", "basic", "client"]) {
      const s = await signIn(EMAIL[k]); who[k] = s;
      check(tree, "1 sign-in", `1.${k}`, `${k} signs in, and /me returns that account (the session works)`,
        `200 ${EMAIL[k]}`, `${s.status} ${s.cookie ? await meEmail(s.cookie) : s.code || "-"}`);
    }

    // 2. INVITE — created by the Administrator, completed anonymously from the mailed link
    const inv = await call(who.admin.cookie, "POST", "/invites", { name: "DDL Invitee", email: EMAIL.invitee, role: "Team Member",
      roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1 });
    check(tree, "2 invite", "2.create", "the Administrator invites a new staff_basic in company 1, and it is emailed",
      "200 emailed=true", `${inv.status} emailed=${inv.json?.emailed}`, inv.json?.error || inv.json?.emailReason || "");
    const invMail = mailTo(EMAIL.invitee);
    const invToken = invMail.length ? linkToken(invMail[0].raw, "invite") : null;
    const okTok = (t) => (t && !t.startsWith("AMBIGUOUS") ? "token" : t || "no-token");
    check(tree, "2 invite", "2.mail", "the sink received EXACTLY ONE mail to the invitee, carrying ?invite=<token>",
      "1 token", `${invMail.length} ${okTok(invToken)}`);
    const tok = encodeURIComponent(invToken || "none");
    const val = await call("", "GET", `/invites/${tok}`);
    check(tree, "2 invite", "2.validate", "anonymous GET /invites/<token> validates it, naming the invitee",
      `200 ${EMAIL.invitee}`, `${val.status} ${val.json?.invite?.email || code(val)}`);
    const beforeStatus = onDisk(EMAIL.invitee)?.status || "absent";
    const comp = await call("", "POST", `/invites/${tok}/complete`, { password: INVITE_PW, confirmation: INVITE_PW });
    check(tree, "2 invite", "2.complete", "anonymous POST /invites/<token>/complete succeeds",
      "200 true -", `${comp.status} ${comp.json?.ok === true} ${code(comp)}`, comp.json?.error || "");
    const invRow = onDisk(EMAIL.invitee);
    check(tree, "2 invite", "2.store", "the STORE: invited -> active, inviteUsedAt set",
      "invited->active used", `${beforeStatus}->${invRow?.status || "absent"} ${invRow?.inviteUsedAt ? "used" : "unused"}`);
    const invSign = await signIn(EMAIL.invitee, INVITE_PW);
    check(tree, "2 invite", "2.signin", "the invitee signs in with the chosen password, and /me shows them",
      `200 ${EMAIL.invitee}`, `${invSign.status} ${invSign.cookie ? await meEmail(invSign.cookie) : invSign.code || "-"}`);

    // 3. FORGOT-PASSWORD REQUEST — anonymous
    const rq = await call("", "POST", "/password-reset/request", { email: EMAIL.basic });
    check(tree, "3 forgot", "3.request", "anonymous POST /password-reset/request answers the generic 200",
      "200 generic", `${rq.status} ${rq.json?.message === GENERIC ? "generic" : code(rq)}`);
    const rMail = mailTo(EMAIL.basic);
    const rToken = rMail.length ? linkToken(rMail[0].raw, "reset") : null;
    check(tree, "3 forgot", "3.mail", "the sink received exactly one mail to that address, carrying ?reset=<token>",
      "1 token", `${rMail.length} ${okTok(rToken)}`);
    const basicRow = onDisk(EMAIL.basic);
    const sha = rToken ? crypto.createHash("sha256").update(rToken, "utf8").digest("hex") : "no-token";
    check(tree, "3 forgot", "3.store", "the STORE holds sha256(mailed token) as that account's passwordResetTokenHash",
      "matches", basicRow?.passwordResetTokenHash && basicRow.passwordResetTokenHash === sha ? "matches" : `hash=${basicRow?.passwordResetTokenHash ? "other" : "unset"}`);

    // 4. RESET COMPLETION — anonymous, with the mailed token and a strong password
    const oldHash = basicRow?.passwordHash || null;
    const done = await call("", "POST", "/password-reset/complete", { token: rToken || "none", password: RESET_PW, confirmation: RESET_PW });
    check(tree, "4 reset", "4.complete", "anonymous POST /password-reset/complete succeeds",
      "200 true -", `${done.status} ${done.json?.ok === true} ${code(done)}`, done.json?.error || "");
    const after = onDisk(EMAIL.basic);
    const cleared = after && ["passwordResetTokenHash", "passwordResetAction", "passwordResetIssuedAt", "passwordResetExpiresAt"].every((k) => !after[k]);
    check(tree, "4 reset", "4.store", "the STORE: password hash changed, reset fields cleared",
      "changed cleared", `${oldHash && after?.passwordHash && after.passwordHash !== oldHash ? "changed" : "unchanged"} ${cleared ? "cleared" : "set"}`);
    const oldTry = await signIn(EMAIL.basic, PW);
    check(tree, "4 reset", "4.old", "sign-in with the OLD password is refused by sign-in itself (401)", 401, oldTry.status, oldTry.code || "");
    const newTry = await signIn(EMAIL.basic, RESET_PW);
    check(tree, "4 reset", "4.new", "sign-in with the NEW password works, and /me shows them",
      `200 ${EMAIL.basic}`, `${newTry.status} ${newTry.cookie ? await meEmail(newTry.cookie) : newTry.code || "-"}`);

    // 5. THE CLIENT'S ALLOWED WRITES — on its own collection task, judged on what Odoo received
    const cc = who.client.cookie;
    const text = `ddl client note ${RUN}`;
    const m = await call(cc, "POST", `/tasks/${TASK}/message`, { body: text });
    check(tree, "5 client", "5.message", "client POST tasks/:id/message", "201 -", `${m.status} ${code(m)}`, m.json?.error || "");
    check(tree, "5 client", "5.message.effect", "  ...Odoo received message_post on THAT task with that text", 1,
      odooCalls.filter((c) => c.model === "project.task" && c.method === "message_post" && Number(c.args?.[0]?.[0]) === TASK && String(c.kwargs?.body || "").includes(text)).length);
    const fileName = `ddl-${RUN}.pdf`;
    const a = await call(cc, "POST", `/tasks/${TASK}/attachment`, { fileName, data: Buffer.from("ddl bytes").toString("base64") });
    check(tree, "5 client", "5.attachment", "client POST tasks/:id/attachment", "201 -", `${a.status} ${code(a)}`, a.json?.error || "");
    const created = odoo["ir.attachment"].find((r) => r.name === fileName && r.res_model === "project.task");
    const attId = created?.id ?? null;
    check(tree, "5 client", "5.attachment.effect", "  ...Odoo created that ir.attachment on THAT task, and the response names its id",
      "created same-id", `${created && odooCalls.some((c) => c.model === "ir.attachment" && c.method === "create" && Number(c.args?.[0]?.res_id) === TASK && c.args?.[0]?.name === fileName) ? "created" : "absent"} ${attId !== null && Number(a.json?.attachmentId) === attId ? "same-id" : `id=${a.json?.attachmentId}`}`);
    // DELETE of the client's own document. CLIENT_ALLOWED_ROUTES admits it and the backstop must pass it; with the
    // LIVE roles it is then refused by the UID 1722 feature gate (viewProjects), which exempts only the three POST
    // portal writes — on the base as well. That is recorded as it is: refused by ITS OWN gate, nothing archived.
    const archivedIds = () => odooCalls.filter((c) => c.model === "ir.attachment" && c.method === "write" && Number(c.args?.[1]?.res_id) === 0).flatMap((c) => (c.args?.[0] || []).map(Number));
    const unlinkedIds = () => odooCalls.filter((c) => c.model === "ir.attachment" && c.method === "unlink").flatMap((c) => (c.args?.[0] || []).map(Number));
    const fate = (id) => (archivedIds().includes(id) ? "archived" : unlinkedIds().includes(id) ? "unlinked" : "untouched");
    const del = await call(cc, "DELETE", `/attachments/${MARKED}`);
    check(tree, "5 client", "5.delete.live", "client DELETE attachments/<its own document>, LIVE roles: passes the backstop, refused by ITS OWN gate",
      "403 CAPABILITY_DISABLED untouched", `${del.status} ${code(del)} ${fate(MARKED)}`, del.json?.error || "");
    // ...and when the later gates DO admit it (a grant no live role holds), the write lands.
    const g = await signIn(EMAIL.granted);
    const gdel = await call(g.cookie, "DELETE", `/attachments/${MARKED}`);
    check(tree, "5 client", "5.delete.granted", `client granted ${DELETE_GRANT.join("+")} DELETEs its own document`, "200 true -",
      `${gdel.status} ${gdel.json?.deleted === true} ${code(gdel)}`, `signin ${g.status} ${gdel.json?.error || ""}`);
    const taskState = odoo["project.task"].find((t) => t.id === TASK)?.state;
    check(tree, "5 client", "5.delete.effect", "  ...Odoo received the archive (write res_id 0) of THAT id, and the task is still open",
      "archived 01_in_progress", `${fate(MARKED)} ${taskState}`);
    const gOut = await call(g.cookie, "POST", "/signout");
    const sub = await call(cc, "POST", `/tasks/${TASK}/submit-completion`, {});
    check(tree, "5 client", "5.submit", "client POST tasks/:id/submit-completion", "200 true -", `${sub.status} ${sub.json?.submitted === true} ${code(sub)}`, sub.json?.error || "");
    const appr = (readJson(path.join(data, "task-approvals.json")) || []).filter((x) => Number(x.taskId) === TASK);
    const note = odooCalls.filter((c) => c.model === "project.task" && c.method === "message_post" && Number(c.args?.[0]?.[0]) === TASK && /Submitted for approval/.test(String(c.kwargs?.body || ""))).length;
    check(tree, "5 client", "5.submit.effect", "  ...task-approvals.json holds one source:client entry for THAT task, and Odoo got the submission note",
      "1 client 1", `${appr.length} ${appr[0]?.source || "-"} ${note}`);
    const cBefore = (await call(cc, "GET", "/me")).status;
    const cOut = await call(cc, "POST", "/signout");
    const cAfter = (await call(cc, "GET", "/me")).status;
    check(tree, "5 client", "5.signout", "client sign-out: session live before, 200, dead after", "200/200/401", `${cBefore}/${cOut.status}/${cAfter}`, code(cOut));

    // 6. STAFF SIGN-OUT — on the session the NEW password opened (the reset ended the earlier one)
    const bc = newTry.cookie;
    const sBefore = (await call(bc, "GET", "/me")).status;
    const sOut = await call(bc, "POST", "/signout");
    const sAfter = (await call(bc, "GET", "/me")).status;
    check(tree, "6 staff", "6.signout", "staff_basic sign-out: session live before, 200, dead after", "200/200/401", `${sBefore}/${sOut.status}/${sAfter}`, code(sOut));

    // 7. THE CORS PREFLIGHT — the browser's OPTIONS before a JSON write. Every method but GET, HEAD and OPTIONS
    //    is a write since the verb round; OPTIONS must still be answered, or no browser write happens at all.
    const pre = await new Promise((resolve) => {
      const q = http.request({ host: "127.0.0.1", port: PORT, method: "OPTIONS", path: "/integrations/odoo/personal-tasks",
        headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } },
        (r) => { r.resume(); r.on("end", () => resolve({ status: r.statusCode, methods: String(r.headers["access-control-allow-methods"] || "") })); });
      q.on("error", (e) => resolve({ status: -1, methods: e.message }));
      q.end();
    });
    check(tree, "7 preflight", "7.preflight", "OPTIONS preflight for a POST: answered, and POST is an allowed method", "204 true",
      `${pre.status} ${/(^|,)\s*POST\s*(,|$)/.test(pre.methods)}`, pre.methods);

    check(tree, "context", "X.none", "no response in this drive carried code SCOPE_FORBIDDEN_WRITE", "0", forbidden.length, forbidden.join("; "));
  } finally {
    await stop();
  }
}

let crashed = null;
try {
  for (const [p, what] of [[MOCK, "Odoo mock"], [SMTP, "SMTP sink"]]) if (!(await portFree(p))) throw new Error(`port ${p} (${what}) is held by another process`);
  await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK, "127.0.0.1", r); });
  await new Promise((r, j) => { sink.once("error", j); sink.listen(SMTP, "127.0.0.1", r); });
  await drive(MUTANT ? `FIX~${MUTANT}` : "FIX", FIX);
  if (!SKIP_BASE) await drive("BASE", BASE);
} catch (e) { crashed = e; }
try { mock.close(); sink.close(); } catch {}

const pad = (v, n) => (String(v) + " ".repeat(n)).slice(0, n);
for (const r of rows) console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.tree, 12)} ${pad(r.id, 20)} ${pad(r.name, 104)} want=${pad(r.want, 34)} got=${pad(r.got, 34)} ${r.note}`);
const tally = (t) => { const rs = rows.filter((r) => r.tree === t); return `${rs.filter((r) => r.ok).length}/${rs.length}`; };
const fixTree = MUTANT ? `FIX~${MUTANT}` : "FIX";
console.log(`${LF}${fixTree}: ${tally(fixTree)} passed`);
if (!SKIP_BASE) console.log(`BASE: ${tally("BASE")} passed — every row must pass here too, or the fixture is wrong`);
if (crashed) console.error("COULD NOT LOOK:", crashed.stack || crashed);
if (process.env.DDL_OUT) fs.writeFileSync(process.env.DDL_OUT, JSON.stringify({ mutant: MUTANT || null, rows }, null, 1));
const allOk = rows.length > 0 && rows.every((r) => r.ok);
process.exit(crashed ? 2 : allOk ? 0 : 1);
