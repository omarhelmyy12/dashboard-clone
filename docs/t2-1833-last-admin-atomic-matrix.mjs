// 1833 — THE LAST-ADMINISTRATOR GUARD READS AND ACTS IN ONE STEP: TWO CONCURRENT REMOVALS CANNOT BOTH SUCCEED.
// PUT /accounts/:id checked "would this remove the last Administrator?" early, then awaited Odoo (verifyClientCompanyId)
// before writing the role. Two Administrators demoting each other at the same moment both passed the check and both
// wrote: no Administrator left. The guard is now re-read in the same synchronous step as the write, and a refused
// client bind restores the account instead of leaving a half-applied demotion on the live object.
//
// ISOLATED HARNESS: a loopback Odoo mock that answers res.partner reads SLOWLY (so both requests are in flight at
// once), the real server on free ports, a temp data folder, made-up accounts.
//
// Rows: RACE-PUT (each of the only two Administrators demotes the other, concurrently: exactly one succeeds, one
// Administrator remains on disk and can still sign in); RACE-DELETE+PUT (one deletes the other while the other demotes
// the first: one Administrator remains); BIND (a demotion whose client bind is refused leaves the account an
// Administrator in memory, so a later last-Administrator check still counts it); CONTROL (the mock really overlapped
// the two requests: both reached Odoo before either answered).
//
// Run: node docs/t2-1833-last-admin-atomic-matrix.mjs            (T2LA_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2LA_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const PW = "Harness-Admins-2026!";
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });

// The mock: company partner 11 is a unique client company. Partner 13 answers "company" to its FIRST read and "contact"
// to every later one: the route's validation (first read) passes and its bind (second read, after the role is written)
// is refused, which is the path that has to put the account back.
let inFlight = 0; let maxInFlight = 0; let reads13 = 0;
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", async () => {
    let out = true; let slow = false;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object") {
        const [, , , model, method, args = []] = params.args;
        if (model === "res.partner" && method === "read") {
          slow = true;
          const id = Number((args[0] || [])[0]);
          if (id === 13) reads13 += 1;
          out = id === 11 ? [{ id: 11, is_company: true, name: "Harness Client Co" }] : id === 13 ? [{ id: 13, is_company: reads13 === 1, name: "Harness Flip Co" }] : [];
        } else if (model === "res.partner" && method === "search_read") out = [{ id: 11, name: "Harness Client Co" }, { id: 13, name: "Harness Flip Co" }];
        else out = method === "fields_get" ? {} : method === "search_count" ? 0 : [];
      }
    } catch { out = true; }
    if (slow) { inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight); await new Promise((r) => setTimeout(r, 400)); inFlight -= 1; }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
const MOCK_PORT = await listen(mock);

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const admin = (id, name) => ({ id, name, email: `${name.toLowerCase().replace(/\s+/g, ".")}@t2la.example.test`, role: "Administrator", roleKey: "admin",
  roleTemplateKey: "administrator", allowedPages: null, clientId: null, status: "active", createdAt: new Date().toISOString(), invitedBy: "t2la", passwordHash: hash(PW) });
async function boot(accounts) {
  const probe = http.createServer(); const port = await listen(probe); await new Promise((r) => probe.close(r));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "t2la-"));
  const env = { ...process.env, DATA_DIR: path.join(root, "data"), SESSION_DIR: path.join(root, "sessions"), API_PORT: String(port), PORT: String(port), NODE_ENV: "development",
    DOTENV_CONFIG_PATH: path.join(root, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "t2la_synthetic",
    ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    SESSION_SECRET: "t2la-harness-not-a-real-secret-000000",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2la-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
  for (const d of [env.DATA_DIR, env.SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(env.DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
  const child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", (d) => (log += d)); child.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`${base}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
  const signIn = async (email) => {
    const r = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
    return { status: r.status, cookie: (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")]).filter(Boolean).map((c) => String(c).split(";")[0]).join("; ") };
  };
  const call = async (cookie, method, p, body) => {
    const r = await fetch(`${base}${p}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, error: j.error || "" };
  };
  const activeAdmins = () => JSON.parse(fs.readFileSync(path.join(env.DATA_DIR, "accounts.json"), "utf8")).filter((a) => a.roleKey === "admin" && a.status === "active").map((a) => a.id);
  return { up, log: () => log, signIn, call, activeAdmins, stop: () => { try { child.kill(); } catch {} fs.rmSync(root, { recursive: true, force: true }); } };
}

try {
  // RACE-PUT
  let s = await boot([admin(1, "Admin One"), admin(2, "Admin Two")]);
  if (!s.up) throw new Error("the server did not boot:\n" + s.log().split("\n").slice(-15).join("\n"));
  let one = await s.signIn("admin.one@t2la.example.test"); let two = await s.signIn("admin.two@t2la.example.test");
  maxInFlight = 0;
  const [a, b] = await Promise.all([
    s.call(one.cookie, "PUT", "/integrations/odoo/accounts/2", { roleKey: "employee", clientId: 11 }),
    s.call(two.cookie, "PUT", "/integrations/odoo/accounts/1", { roleKey: "employee", clientId: 11 }),
  ]);
  check("CONTROL the two demotions were in flight at the same time (both reached Odoo before either answered)", true, maxInFlight >= 2, `max in flight ${maxInFlight}`);
  check("RACE-PUT exactly one of two concurrent demotions succeeds", [200, 400], [a.status, b.status].sort());
  check("RACE-PUT one active Administrator remains on disk", 1, s.activeAdmins().length);
  const survivor = s.activeAdmins()[0];
  check("RACE-PUT the one that remains can still sign in", 200, (await s.signIn(survivor === 1 ? "admin.one@t2la.example.test" : "admin.two@t2la.example.test")).status);
  s.stop();

  // RACE-DELETE+PUT: One deletes Two while Two demotes One.
  s = await boot([admin(1, "Admin One"), admin(2, "Admin Two")]);
  one = await s.signIn("admin.one@t2la.example.test"); two = await s.signIn("admin.two@t2la.example.test");
  const demote = s.call(two.cookie, "PUT", "/integrations/odoo/accounts/1", { roleKey: "employee", clientId: 11 });
  await new Promise((r) => setTimeout(r, 100)); // the demotion is waiting on Odoo when the delete arrives
  const del = await s.call(one.cookie, "DELETE", "/integrations/odoo/accounts/2");
  const dem = await demote;
  check("RACE-DELETE+PUT the delete lands and the concurrent demotion of the remaining Administrator is refused", [200, 400], [del.status, dem.status], dem.error);
  check("RACE-DELETE+PUT one active Administrator remains on disk", [1], s.activeAdmins());
  s.stop();

  // BIND: a demotion whose client bind is refused must leave nothing behind.
  s = await boot([admin(1, "Admin One"), admin(2, "Admin Two"), admin(3, "Admin Three")]);
  one = await s.signIn("admin.one@t2la.example.test");
  reads13 = 0;
  const refused = await s.call(one.cookie, "PUT", "/integrations/odoo/accounts/2", { roleKey: "employee", clientId: 13 });
  check("BIND a demotion whose client bind is refused AFTER the role was written answers 400", [400, 2], [refused.status, reads13], refused.error);
  const d3 = await s.call(one.cookie, "PUT", "/integrations/odoo/accounts/3", { roleKey: "employee" });
  const d1 = await s.call(one.cookie, "PUT", "/integrations/odoo/accounts/1", { roleKey: "employee" });
  check("BIND the refused demotion left Two an Administrator: Three can be demoted, then One is the last but for Two", [200, 200], [d3.status, d1.status]);
  check("BIND and exactly one Administrator (Two) remains", [2], s.activeAdmins());
  s.stop();
} catch (e) {
  check("the harness ran", "ran", `could not run: ${e.message}`);
}
mock.close();
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1833 last Administrator, atomically: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
