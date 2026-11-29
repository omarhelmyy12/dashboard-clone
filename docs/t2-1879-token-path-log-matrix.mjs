// 1879 — A MALFORMED BODY ON AN INVITE LINK LOGS NO TOKEN. The last-resort error handler logs the request path, and
// /integrations/odoo/invites/<token>/complete carries the invitation token in it: a body the JSON parser rejects fails
// before any route runs, so the handler wrote the live token to the server log. The logged path now replaces the
// segment after /invites/ and /password-reset/, and any other segment long enough to be a token.
//
// ISOLATED HARNESS: the real server on a free port, a dead loopback Odoo URL, a temp data folder, one made-up account.
//
// Rows: INVITE (malformed body on /invites/<token>/complete: 400 scrubbed answer, the token nowhere in the log, the
// path logged as /invites/:token/complete); RESET (the same on /password-reset/<token>); OTHER (a token-shaped segment
// in any other path is redacted too); CONTROL (the log line for each request exists, so "no token" is not an empty log).
//
// Run: node docs/t2-1879-token-path-log-matrix.mjs            (T2TP_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2TP_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });
const probe = http.createServer(); const PORT = await listen(probe); await new Promise((r) => probe.close(r));
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "t2tp-"));
const env = { ...process.env, DATA_DIR: path.join(ROOT, "data"), SESSION_DIR: path.join(ROOT, "sessions"), API_PORT: String(PORT), PORT: String(PORT),
  NODE_ENV: "development", DOTENV_CONFIG_PATH: path.join(ROOT, "absent.env"), ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9"), ODOO_DB: "t2tp_synthetic",
  ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2tp-synthetic", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
for (const d of [env.DATA_DIR, env.SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(env.DATA_DIR, "accounts.json"), JSON.stringify([{ id: 1, name: "Harness Admin", email: "admin@t2tp.example.test", role: "Administrator",
  roleKey: "admin", allowedPages: null, clientId: null, status: "active", passwordHash: null, createdAt: new Date().toISOString(), invitedBy: "t2tp" }]));
const child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; child.stdout.on("data", (d) => (log += d)); child.stderr.on("data", (d) => (log += d));
const stop = () => { try { child.kill(); } catch {} fs.rmSync(ROOT, { recursive: true, force: true }); };
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
if (!up) { console.error("COULD NOT LOOK: the server did not boot\n" + log.split("\n").slice(-20).join("\n")); stop(); process.exit(2); }

const malformed = async (p) => {
  const r = await fetch(`${BASE}${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{\"password\": " });
  const text = await r.text();
  await new Promise((res) => setTimeout(res, 150)); // let the log line land
  return { status: r.status, text };
};
const unhandledLines = () => log.split("\n").filter((l) => l.startsWith("[unhandled POST "));

// A base64url token of the shape the server issues (crypto.randomBytes(32).toString("base64url")).
const INVITE = crypto.randomBytes(32).toString("base64url");
const RESET = crypto.randomBytes(32).toString("base64url");
const OTHER = crypto.randomBytes(24).toString("hex");

const inv = await malformed(`/integrations/odoo/invites/${INVITE}/complete`);
check("INVITE a malformed body gets the scrubbed 400", [400, true], [inv.status, /"code":"BAD_REQUEST"/.test(inv.text)]);
check("INVITE the token is nowhere in the server log", false, log.includes(INVITE));
check("INVITE the path is logged with the token replaced", true, unhandledLines().some((l) => l.includes("/integrations/odoo/invites/:token/complete")), unhandledLines().slice(-1)[0] || "");
const rst = await malformed(`/integrations/odoo/password-reset/${RESET}`);
check("RESET a malformed body on a reset-token path logs no token", [400, false], [rst.status, log.includes(RESET)]);
const oth = await malformed(`/integrations/odoo/tasks/${OTHER}/message`);
check("OTHER a token-shaped segment in any other path is redacted too", [400, false], [oth.status, log.includes(OTHER)]);
check("CONTROL one unhandled-error line per request was logged (the log is not simply empty)", 3, unhandledLines().length);
stop();

let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1879 no token in the logged path: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
