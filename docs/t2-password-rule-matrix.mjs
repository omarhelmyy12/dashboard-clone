// 1811 + 1829 + 1853 — ONE PLACE SETS ANY PASSWORD, and it enforces the rule (12+ characters with upper-case,
// lower-case, a number and a symbol). Invite completion used to accept 6 characters and never saw the form's
// confirmation field; reset completion already had the rule. Both now go through server/account-password.mjs's
// setAccountPassword(), the page's forms read the same rule from shared/password-rule.mjs, and the hasher is private.
//
// ISOLATED HARNESS: a loopback Odoo mock and the real server on free ports, a temp data folder, made-up accounts.
// Nothing here reaches a real host.
//
// Rows:
//   INVITE   6 characters refused; 12 valid accepted (and signs in); mismatch refused; 12 without a symbol refused;
//            an old open tab (no confirmation field) is told to reload; a refused attempt leaves the invite usable.
//   RESET    unchanged: weak refused with the same message, mismatch refused, a missing confirmation refused as a
//            mismatch (as before), a valid reset signs in with the new password and not the old one.
//   DIRECT   the hasher is not exported (a direct call is impossible), server/index.js holds no hashing of its own and
//            assigns no passwordHash, and setAccountPassword() refuses a weak password leaving the account untouched.
//   FORM     both sign-up forms import the shared rule and send `confirmation`; the rebuilt bundle carries the new hint
//            and no 6-character text (built into a temp folder, never dist/).
//
// Run: node docs/t2-password-rule-matrix.mjs            (T2PW_APP=<tree> grades another tree)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2PW_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "t2pw-"));
const DATA_DIR = path.join(ROOT, "data"); const SESSION_DIR = path.join(ROOT, "sessions");
for (const d of [DATA_DIR, SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
const PW = "Harness-Admin-2026!";
const OLD_PW = "Harness-Old-2026!";
const RULE = "Password must be at least 12 characters and include upper-case, lower-case, a number, and a symbol.";
const MISMATCH = "Passwords do not match.";

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });

const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object") { const method = params.args?.[4]; out = method === "fields_get" ? {} : method === "search_count" ? 0 : []; }
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
const MOCK_PORT = await listen(mock);
const probe = http.createServer(); const API_PORT = await listen(probe); await new Promise((r) => probe.close(r));
const BASE = `http://127.0.0.1:${API_PORT}`;

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const sha = (t) => crypto.createHash("sha256").update(String(t), "utf8").digest("hex");
const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
const invite = (token) => ({ status: "invited", passwordHash: null, inviteTokenHash: sha(token), inviteTokenAction: "dashboard-account-invitation",
  inviteIssuedAt: iso(now), inviteExpiresAt: iso(now + 72 * 3600 * 1000), inviteUsedAt: null });
const acct = (o) => ({ allowedPages: null, clientId: null, companyId: 1, createdAt: iso(now), invitedBy: "t2pw", ...o });
const T = Object.fromEntries(["short", "valid", "mismatch", "nosymbol", "oldtab", "reset"].map((k) => [k, `t2pw-${k}-${crypto.randomBytes(16).toString("hex")}`]));
const accounts = [
  acct({ id: 1, name: "Harness Admin", email: "admin@t2pw.example.test", role: "Administrator", roleKey: "admin", roleTemplateKey: "administrator", status: "active", passwordHash: hash(PW) }),
  acct({ id: 20, name: "Invitee Short", email: "short@t2pw.example.test", role: "Employee", roleKey: "employee", ...invite(T.short) }),
  acct({ id: 21, name: "Invitee Valid", email: "valid@t2pw.example.test", role: "Employee", roleKey: "employee", ...invite(T.valid) }),
  acct({ id: 22, name: "Invitee Mismatch", email: "mismatch@t2pw.example.test", role: "Employee", roleKey: "employee", ...invite(T.mismatch) }),
  acct({ id: 23, name: "Invitee Nosymbol", email: "nosymbol@t2pw.example.test", role: "Employee", roleKey: "employee", ...invite(T.nosymbol) }),
  acct({ id: 24, name: "Invitee Oldtab", email: "oldtab@t2pw.example.test", role: "Employee", roleKey: "employee", ...invite(T.oldtab) }),
  acct({ id: 30, name: "Reset Person", email: "reset@t2pw.example.test", role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(OLD_PW),
    passwordResetTokenHash: sha(T.reset), passwordResetAction: "dashboard-password-reset", passwordResetIssuedAt: iso(now), passwordResetExpiresAt: iso(now + 15 * 60 * 1000) }),
];
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), PORT: String(API_PORT), NODE_ENV: "development",
  DOTENV_CONFIG_PATH: path.join(ROOT, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "t2pw_synthetic",
  ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret", ODOO_API_KEY: "synthetic", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2pw-synthetic", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const stop = async () => { try { srv.kill(); } catch {} await new Promise((r) => mock.close(r)); fs.rmSync(ROOT, { recursive: true, force: true }); };
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
if (!up) { console.error("COULD NOT LOOK: the server did not boot\n" + logs.split("\n").slice(-20).join("\n")); await stop(); process.exit(2); }

const post = async (p, body) => { const r = await fetch(`${BASE}${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); let j = {}; try { j = await r.json(); } catch {} return { status: r.status, json: j }; };
const complete = (token, body) => post(`/integrations/odoo/invites/${token}/complete`, body);
const signin = async (email, password) => (await post("/integrations/odoo/signin", { email, password })).status;
const stored = (id) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8")).find((a) => a.id === id);
const inviteLive = async (token) => (await fetch(`${BASE}/integrations/odoo/invites/${token}`)).status;

// ── INVITE ──────────────────────────────────────────────────────────────────────────────────────────────────────
const six = await complete(T.short, { password: "Ab1!xy", confirmation: "Ab1!xy" });
check("INVITE 6 characters (all four classes) refused", [400, RULE], [six.status, six.json.error]);
check("INVITE   ...the account stays invited with no password", ["invited", null], [stored(20)?.status, stored(20)?.passwordHash ?? null]);
check("INVITE   ...and the invite link still works", 200, await inviteLive(T.short));
const eleven = await complete(T.short, { password: "Abcdefgh1!x", confirmation: "Abcdefgh1!x" });
check("INVITE 11 characters refused (the boundary)", [400, RULE], [eleven.status, eleven.json.error]);
const VALID = "Invitee-Chose-12!";
const ok = await complete(T.valid, { password: VALID, confirmation: VALID });
check("INVITE 12+ valid with a matching confirmation accepted", 200, ok.status, String(ok.json.error || ""));
check("INVITE   ...the account is active", "active", stored(21)?.status);
check("INVITE   ...and signs in with the password it chose", 200, await signin("valid@t2pw.example.test", VALID));
const exactly12 = await complete(T.short, { password: "Abcdefgh12!x", confirmation: "Abcdefgh12!x" });
check("INVITE exactly 12 characters accepted (the boundary)", 200, exactly12.status, String(exactly12.json.error || ""));
const mm = await complete(T.mismatch, { password: "Invitee-Chose-12!", confirmation: "Invitee-Chose-13!" });
check("INVITE mismatch refused", [400, MISMATCH], [mm.status, mm.json.error]);
check("INVITE   ...the account stays invited", "invited", stored(22)?.status);
const nosym = await complete(T.nosymbol, { password: "Abcdefghij12", confirmation: "Abcdefghij12" });
check("INVITE 12 characters without a symbol refused", [400, RULE], [nosym.status, nosym.json.error]);
const old = await complete(T.oldtab, { password: "Invitee-Chose-12!" });
check("INVITE an old open tab (no confirmation field) is refused", 400, old.status);
check("INVITE   ...with a reload message, not 'do not match'", true, /reload/i.test(String(old.json.error || "")) && old.json.error !== MISMATCH, String(old.json.error || ""));
check("INVITE   ...and its invite stays usable after the reload", ["invited", 200], [stored(24)?.status, await inviteLive(T.oldtab)]);

// ── RESET (unchanged) ───────────────────────────────────────────────────────────────────────────────────────────
const rWeak = await post("/integrations/odoo/password-reset/complete", { token: T.reset, password: "Ab1!xy", confirmation: "Ab1!xy" });
check("RESET weak refused with the same message", [400, RULE], [rWeak.status, rWeak.json.error]);
const rMm = await post("/integrations/odoo/password-reset/complete", { token: T.reset, password: "Reset-New-2026!", confirmation: "Reset-New-2027!" });
check("RESET mismatch refused", [400, MISMATCH], [rMm.status, rMm.json.error]);
const rMissing = await post("/integrations/odoo/password-reset/complete", { token: T.reset, password: "Reset-New-2026!" });
check("RESET missing confirmation refused as a mismatch (as before)", [400, MISMATCH], [rMissing.status, rMissing.json.error]);
check("RESET   ...refusals leave the old password working", 200, await signin("reset@t2pw.example.test", OLD_PW));
const rOk = await post("/integrations/odoo/password-reset/complete", { token: T.reset, password: "Reset-New-2026!", confirmation: "Reset-New-2026!" });
check("RESET valid accepted", [200, true], [rOk.status, rOk.json.ok]);
check("RESET   ...the new password signs in, the old one does not", [200, 401], [await signin("reset@t2pw.example.test", "Reset-New-2026!"), await signin("reset@t2pw.example.test", OLD_PW)]);
check("RESET   ...and the token is spent", 400, (await post("/integrations/odoo/password-reset/complete", { token: T.reset, password: "Reset-New-2028!", confirmation: "Reset-New-2028!" })).status);

// ── DIRECT: the hasher cannot be reached without the rule ────────────────────────────────────────────────────────
const modPath = path.join(APP, "server", "account-password.mjs");
const mod = fs.existsSync(modPath) ? await import(pathToFileURL(modPath).href) : null;
check("DIRECT the one setter exists (server/account-password.mjs)", true, Boolean(mod && typeof mod.setAccountPassword === "function"));
check("DIRECT no hashing function is exported (a direct call is impossible)", ["setAccountPassword", "verifyPassword"], mod ? Object.keys(mod).sort() : null);
if (mod) {
  const victim = { passwordHash: "unchanged" };
  check("DIRECT setAccountPassword refuses a weak password and leaves the account untouched", [RULE, "unchanged"], [mod.setAccountPassword(victim, "short", "short"), victim.passwordHash]);
  const fine = {}; mod.setAccountPassword(fine, VALID, VALID);
  check("DIRECT   ...and a valid one yields a hash the old scheme verifies", true, mod.verifyPassword(VALID, fine.passwordHash) && /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(fine.passwordHash));
}
const indexText = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
// The detector, graded on a control: a hasher put back into index.js must be seen.
const hashesHere = (text) => /scryptSync\s*\(|function\s+hashPassword\b|\.passwordHash\s*=[^=]/.test(text);
check("DIRECT server/index.js holds no hashing and assigns no passwordHash", false, hashesHere(indexText));
check("DIRECT   ...CONTROL: the detector sees a hasher put back", [true, true], [hashesHere(`${indexText}\nfunction hashPassword(p) { return crypto.scryptSync(p, "s", 64); }`), hashesHere(`${indexText}\na.passwordHash = x;`)]);
const serverFiles = fs.readdirSync(path.join(APP, "server")).filter((f) => /\.(m?js)$/.test(f)).filter((f) => f !== "account-password.mjs");
check("DIRECT no other server file hashes or assigns passwordHash", [], serverFiles.filter((f) => hashesHere(fs.readFileSync(path.join(APP, "server", f), "utf8"))));

// ── FORM + BUNDLE ──────────────────────────────────────────────────────────────────────────────────────────────
const authScreen = fs.readFileSync(path.join(APP, "src", "components", "AuthScreen.jsx"), "utf8");
const appJsx = fs.readFileSync(path.join(APP, "src", "App.jsx"), "utf8");
const sendsConfirmation = (text) => /invites\/[^`]*\/complete`[\s\S]{0,300}?JSON\.stringify\(\{\s*password:\s*\w+,\s*confirmation:\s*\w+\s*\}\)/.test(text);
check("FORM the sign-up form sends its confirmation field (AuthScreen.jsx)", true, sendsConfirmation(authScreen));
check("FORM the legacy overlay sends it too (App.jsx)", true, sendsConfirmation(appJsx));
check("FORM both read the shared rule", [true, true], [/from "\.\.\/\.\.\/shared\/password-rule\.mjs"/.test(authScreen), /from "\.\.\/shared\/password-rule\.mjs"/.test(appJsx)]);
check("FORM no form still says 6 characters", [false, false], [/6 characters/.test(authScreen), /6 characters/.test(appJsx)]);
const vite = path.join(APP, "node_modules", "vite", "bin", "vite.js");
if (fs.existsSync(vite)) {
  const outDir = path.join(ROOT, "bundle");
  const b = spawnSync(process.execPath, [vite, "build", "--outDir", outDir, "--emptyOutDir"], { cwd: APP, encoding: "utf8", timeout: 180000 });
  const js = b.status === 0 ? fs.readdirSync(path.join(outDir, "assets")).filter((f) => f.endsWith(".js")).map((f) => fs.readFileSync(path.join(outDir, "assets", f), "utf8")).join("\n") : "";
  check("BUNDLE rebuilds locally", 0, b.status, b.status === 0 ? "vite build into a temp folder" : String(b.stderr || "").slice(-200));
  check("BUNDLE carries the rule and the new hint, and no 6-character text", [true, true, false], [js.includes(RULE), js.includes("At least 12 characters, with upper"), js.includes("At least 6 characters")]);
} else check("BUNDLE rebuilds locally", "vite present", "vite missing", "run npm ci first");

// ── report ─────────────────────────────────────────────────────────────────────────────────────────────────────
check("LOGS no password or token in the server output", false, [VALID, "Reset-New-2026!", ...Object.values(T)].some((v) => logs.includes(v)));
await stop();
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note ? `  (${r.note})` : ""}`); }
console.log(`\nt2 password rule: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
