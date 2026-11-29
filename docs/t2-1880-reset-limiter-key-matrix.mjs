// 1880 — A MADE-UP FORWARDING HEADER CANNOT RESET THE PASSWORD-RESET LIMIT. The limiter (5 requests per 15 minutes)
// keyed on req.ip, and under `trust proxy` 1 req.ip is the rightmost X-Forwarded-For entry: a caller with no proxy in
// front writes it, so a new made-up header per request gave it a fresh limit. The key is now the address the outermost
// TRUSTED proxy saw (RESET_LIMIT_TRUSTED_PROXIES; 0 = the socket peer, the default). The production chain is not
// checked here (Parked sheet: confirm it, then set the count).
//
// ISOLATED HARNESS: the real server on free ports, a dead loopback Odoo URL, temp data folders, one made-up account.
// The made-up addresses are documentation ranges (RFC 5737), never real hosts.
//
// Rows: DEFAULT (0 trusted proxies: 5 requests with 5 different made-up headers are answered, the 6th with a 6th
// header is refused 429); ONE PROXY (1 trusted proxy, emulated by the caller sending what a proxy appends: changing
// the made-up entries to its left does not reset the limit; a different proxy-written entry is a different client
// with its own limit).
//
// Run: node docs/t2-1880-reset-limiter-key-matrix.mjs            (T2RL_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2RL_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });

async function boot(extraEnv) {
  const probe = http.createServer(); const port = await listen(probe); await new Promise((r) => probe.close(r));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "t2rl-"));
  const env = { ...process.env, DATA_DIR: path.join(root, "data"), SESSION_DIR: path.join(root, "sessions"), API_PORT: String(port), PORT: String(port),
    NODE_ENV: "development", DOTENV_CONFIG_PATH: path.join(root, "absent.env"), ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9"), ODOO_DB: "t2rl_synthetic",
    ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2rl-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`, ...extraEnv };
  for (const k of Object.keys(env)) if (/^SMTP_/.test(k)) delete env[k];
  if (extraEnv.RESET_LIMIT_TRUSTED_PROXIES === undefined) delete env.RESET_LIMIT_TRUSTED_PROXIES;
  for (const d of [env.DATA_DIR, env.SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(env.DATA_DIR, "accounts.json"), JSON.stringify([{ id: 1, name: "Harness Admin", email: "admin@t2rl.example.test", role: "Administrator",
    roleKey: "admin", allowedPages: null, clientId: null, status: "active", passwordHash: null, createdAt: new Date().toISOString(), invitedBy: "t2rl" }]));
  const child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", (d) => (log += d)); child.stderr.on("data", (d) => (log += d));
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
  const reset = async (xff) => (await fetch(`http://127.0.0.1:${port}/integrations/odoo/password-reset/request`, { method: "POST",
    headers: { "Content-Type": "application/json", ...(xff ? { "X-Forwarded-For": xff } : {}) }, body: JSON.stringify({ email: "nobody@t2rl.example.test" }) })).status;
  return { up, log: () => log, reset, stop: () => { try { child.kill(); } catch {} fs.rmSync(root, { recursive: true, force: true }); } };
}

// DEFAULT: nothing configured.
const d = await boot({});
if (!d.up) { console.error("COULD NOT LOOK: the server did not boot\n" + d.log().split("\n").slice(-20).join("\n")); d.stop(); process.exit(2); }
const first = [];
for (let i = 1; i <= 5; i += 1) first.push(await d.reset(`192.0.2.${i}`));
check("DEFAULT five requests, each with a different made-up X-Forwarded-For, are answered", [200, 200, 200, 200, 200], first);
check("DEFAULT the sixth, with a sixth made-up header, is refused: the header did not reset the limit", 429, await d.reset("192.0.2.6"));
check("DEFAULT the boot line says the key is the socket peer", true, /\[reset-limit\] keyed on the socket peer/.test(d.log()));
d.stop();

// ONE PROXY: the caller plays a proxy that appends the client address it saw (198.51.100.7) after whatever the client sent.
const p = await boot({ RESET_LIMIT_TRUSTED_PROXIES: "1" });
if (!p.up) { console.error("COULD NOT LOOK: the one-proxy server did not boot"); p.stop(); process.exit(2); }
const viaProxy = [];
for (let i = 1; i <= 5; i += 1) viaProxy.push(await p.reset(`192.0.2.${i}, 198.51.100.7`));
check("ONE PROXY five requests from one proxy-written client with different made-up entries to its left are answered", [200, 200, 200, 200, 200], viaProxy);
check("ONE PROXY the sixth, with yet another made-up entry, is refused: only the proxy-written entry counts", 429, await p.reset("192.0.2.99, 198.51.100.7"));
check("ONE PROXY a different proxy-written client has its own limit", 200, await p.reset("192.0.2.1, 198.51.100.8"));
p.stop();

let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1880 reset limiter key: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
