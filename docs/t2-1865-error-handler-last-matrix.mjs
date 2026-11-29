// 1865 — THE SCRUBBING ERROR HANDLER IS REGISTERED AFTER EVERY ROUTE, AND A ROUTE REGISTERED AFTER IT FAILS THIS TEST.
// Express hands an error only to an error handler registered after the layer that raised it. The last-resort handler
// (lastResortErrorHandler, server/index.js) was registered at the listen call while the engagement, milestone,
// closing, automation and every CRM route were registered below it, so an error thrown in any of those went to
// Express's default handler instead. It is now the last registration in the file.
//
// Rows:
//   STATIC   the handler is registered exactly once, and no app.<verb>/use/all/route call follows it in server/index.js;
//            no other server module registers on the app.
//   BOOT     the real server's own boot line says the handler is the last layer (0 after it); a malformed body still
//            gets the scrubbed JSON answer with no stack.
//   CONTROL  a copy of the tree with ONE route appended after the handler: the static row flags it, its boot line
//            reports 1 layer after, and that route's thrown error reaches Express's default handler (HTML, with the
//            stack in development) instead of the scrubbed JSON. This is the row the ticket asks for: registering a
//            route after the handler fails the test.
//
// ISOLATED HARNESS: loopback-only (a dead loopback Odoo URL), free ports, temp data folders, no accounts needed.
//
// Run: node docs/t2-1865-error-handler-last-matrix.mjs            (T2EH_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2EH_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
const REGISTRATION = 'if (LEAK_DISABLED !== "handler") app.use(lastResortErrorHandler);';
const APP_CALL = /\bapp\s*\.\s*(get|post|put|patch|delete|use|all|route|options|head)\s*\(/g;

// ── STATIC ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Registrations after the handler, in source order. Comments are removed first so prose cannot count.
function registrationsAfterHandler(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
  const count = code.split(REGISTRATION).length - 1;
  if (count !== 1) return { count, after: null };
  const tail = code.slice(code.indexOf(REGISTRATION) + REGISTRATION.length);
  return { count, after: [...tail.matchAll(APP_CALL)].map((m) => m[0]) };
}
const indexSrc = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
const real = registrationsAfterHandler(indexSrc);
check("STATIC the handler is registered exactly once", 1, real.count);
check("STATIC no route or middleware is registered after it", [], real.after);
const others = fs.readdirSync(path.join(APP, "server")).filter((f) => /\.m?js$/.test(f) && f !== "index.js")
  .filter((f) => APP_CALL.test(fs.readFileSync(path.join(APP, "server", f), "utf8").replace(/\/\/[^\n]*/g, "")));
check("STATIC no other server module registers on the app", [], others);

// ── BOOT (and the CONTROL, which boots a copy) ──────────────────────────────────────────────────────────────────
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });
async function boot(tree) {
  const probe = http.createServer(); const port = await listen(probe); await new Promise((r) => probe.close(r));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "t2eh-"));
  const env = { ...process.env, DATA_DIR: path.join(root, "data"), SESSION_DIR: path.join(root, "sessions"), API_PORT: String(port), PORT: String(port),
    NODE_ENV: "development", DOTENV_CONFIG_PATH: path.join(root, "absent.env"), ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9"), ODOO_DB: "t2eh_synthetic",
    ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2eh-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
  for (const d of [env.DATA_DIR, env.SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
  // The server refuses to seed an empty data folder, so it gets one made-up account (never signed in to).
  fs.writeFileSync(path.join(env.DATA_DIR, "accounts.json"), JSON.stringify([{ id: 1, name: "Harness Admin", email: "admin@t2eh.example.test", role: "Administrator",
    roleKey: "admin", allowedPages: null, clientId: null, status: "active", passwordHash: null, createdAt: new Date().toISOString(), invitedBy: "t2eh" }]));
  const child = spawn(process.execPath, ["server/index.js"], { cwd: tree, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", (d) => (log += d)); child.stderr.on("data", (d) => (log += d));
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
  return { base: `http://127.0.0.1:${port}`, up, log: () => log, stop: () => { try { child.kill(); } catch {} fs.rmSync(root, { recursive: true, force: true }); } };
}
const handlerLine = (log) => (log.match(/\[error-handler\][^\n]*/) || [""])[0];

const live = await boot(APP);
if (!live.up) { console.error("COULD NOT LOOK: the server did not boot\n" + live.log().split("\n").slice(-20).join("\n")); live.stop(); process.exit(2); }
check("BOOT the server says the handler is the last layer", true, /: 0 layer\(s\) after it/.test(handlerLine(live.log())), handlerLine(live.log()));
const bad = await fetch(`${live.base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{not json" });
const badText = await bad.text();
check("BOOT a malformed body gets the scrubbed JSON answer, no stack", [400, true, false], [bad.status, /"code":"BAD_REQUEST"/.test(badText), /at\s+\S+\s+\(|node_modules|\.js:\d+/.test(badText)]);
live.stop();

// CONTROL: the same tree with one throwing route appended after the handler.
const copy = fs.mkdtempSync(path.join(os.tmpdir(), "t2eh-tree-"));
try {
  for (const d of ["server", "shared"]) fs.cpSync(path.join(APP, d), path.join(copy, d), { recursive: true });
  fs.copyFileSync(path.join(APP, "package.json"), path.join(copy, "package.json"));
  fs.symlinkSync(fs.realpathSync(path.join(APP, "node_modules")), path.join(copy, "node_modules"), "dir");
  const mutated = indexSrc.replace(REGISTRATION, `${REGISTRATION}\napp.get("/t2eh-after-handler", () => { throw new Error("t2eh control"); });`);
  fs.writeFileSync(path.join(copy, "server", "index.js"), mutated);
  const flagged = registrationsAfterHandler(mutated);
  check("CONTROL the static row flags a route registered after the handler", 1, (flagged.after || []).length);
  const m = await boot(copy);
  if (!m.up) throw new Error("the control copy did not boot");
  check("CONTROL its boot line reports the layer after the handler", true, /: 1 layer\(s\) after it/.test(handlerLine(m.log())), handlerLine(m.log()));
  const r = await fetch(`${m.base}/t2eh-after-handler`);
  const text = await r.text();
  check("CONTROL that route's error misses the scrubbing handler (Express's default page, not the JSON)", [500, false], [r.status, /"code":"INTERNAL_ERROR"/.test(text)]);
  m.stop();
} catch (e) {
  check("CONTROL ran", "ran", `could not run: ${e.message}`);
} finally {
  fs.rmSync(copy, { recursive: true, force: true });
}

let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1865 error handler registered last: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
