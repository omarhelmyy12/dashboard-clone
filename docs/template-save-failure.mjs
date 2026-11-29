// TEMPLATE SAVES THAT FAIL ARE REPORTED AS FAILURES (the operator's early fix, CRM fast track, 22 Sep).
//
// The Settings routes that create, edit, archive and delete a service template, and the three assignment-template
// routes, change the in-memory list and then write it to DATA_DIR. They used to answer success whatever the write
// did, so a template could look saved and vanish at the next restart. This suite boots the real server, saves
// normally (the main path), then turns each store file into a directory so the next write fails, and checks every
// route: it must answer 500 SAVE_FAILED and leave the list exactly as it was. Last, the file comes back and a save
// works again.
//
// Odoo is a loopback mock owned by this file (the shared loopback check); no .env is read.
// Run: node docs/template-save-failure.mjs      Env: TSF_APP (app under test; default this repo)
// Exit: 0 every row passes · 1 a row fails · 2 could not look.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.TSF_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "template-save-failure-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
const PW = `TemplateSave-${crypto.randomBytes(9).toString("hex")}!`;
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const rows = [];
function check(name, want, got) {
  const w = JSON.stringify(want); const g = JSON.stringify(got); const ok = w === g;
  rows.push(ok); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  want=${w} got=${g}`}`);
}

// ── fixture: one Administrator ─────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const ADMIN_EMAIL = "admin@template-save.example.test";
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([{ id: 1, name: "Harness Administrator", email: ADMIN_EMAIL,
  role: "admin", position: "admin", roleKey: "admin", allowedPages: null, clientId: null, capabilities: [],
  capabilityOverrides: { allow: [], deny: [] }, status: "active", passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "harness" }]));
fs.copyFileSync(path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json"), path.join(DATA_DIR, "roles.json"));
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: 1 }));

// ── loopback Odoo mock: answers every read with nothing ────────────────────────────────────────────
const mock = http.createServer((req, res) => { let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
  let out = [];
  try { const { params } = JSON.parse(body || "{}"); if (params?.service === "common") out = 2; else if (params?.args?.[4] === "fields_get") out = {}; } catch {}
  res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
}); });

let server; let logs = ""; let exitCode = 0;
try {
  const mockPort = await freePort(); await new Promise((r) => mock.listen(mockPort, "127.0.0.1", r));
  const apiPort = await freePort(); const API = `http://127.0.0.1:${apiPort}`;
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_)/.test(k)));
  server = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: { ...baseEnv,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), DATA_DIR, SESSION_DIR, API_PORT: String(apiPort),
    NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${mockPort}/odoo`), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    APP_BASE_URL: "https://template-save.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `${API}/auth/callback` } });
  server.stdout.on("data", (d) => (logs += d)); server.stderr.on("data", (d) => (logs += d));
  let up = false;
  for (let i = 0; i < 200 && !up; i += 1) { try { const r = await fetch(`${API}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await sleep(100); }
  if (!up) throw Object.assign(new Error(`the server did not start\n${logs.slice(-2000)}`), { couldNotLook: true });
  const signin = await fetch(`${API}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: ADMIN_EMAIL, password: PW }) });
  if (signin.status !== 200) throw Object.assign(new Error(`the Administrator could not sign in (${signin.status})`), { couldNotLook: true });
  const cookie = (signin.headers.get("set-cookie") || "").split(";")[0];
  const call = async (method, route, body) => {
    const r = await fetch(`${API}${route}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = await r.json().catch(() => ({})); return { status: r.status, code: d.code || null, body: d };
  };
  const services = async () => (await call("GET", "/integrations/odoo/services")).body.services.map((s) => ({ name: s.name, archived: !!s.archived })).sort((a, b) => a.name.localeCompare(b.name));
  const named = async () => (await call("GET", "/integrations/odoo/named-templates")).body.templates.map((t) => ({ id: t.id, name: t.name, defaultForManagerId: t.defaultForManagerId ?? null }));
  const stages = { "Stage one": [{ name: "First task", requires: "message" }] };
  const SVC_PATH = path.join(DATA_DIR, "service-templates.json"); const NAMED_PATH = path.join(DATA_DIR, "named-templates.json");
  const breakStore = (p) => { fs.rmSync(p, { force: true }); fs.mkdirSync(p); };     // a directory: every write to it fails
  const mendStore = (p) => { fs.rmSync(p, { recursive: true, force: true }); };

  console.log("== service templates: the main path");
  const created = await call("POST", "/integrations/odoo/services", { name: "Harness Service A", stages });
  check("a template is created (200)", 200, created.status);
  check("it is on disk", true, JSON.parse(fs.readFileSync(SVC_PATH, "utf8")).some((t) => t.name === "Harness Service A"));

  console.log("== service templates: the write fails");
  const svcBefore = await services();
  breakStore(SVC_PATH);
  const c2 = await call("POST", "/integrations/odoo/services", { name: "Harness Service B", stages });
  check("create answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [c2.status, c2.code]);
  const e2 = await call("PUT", `/integrations/odoo/services/${encodeURIComponent("Harness Service A")}`, { name: "Harness Service A2", stages });
  check("edit answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [e2.status, e2.code]);
  const a2 = await call("PATCH", `/integrations/odoo/services/${encodeURIComponent("Harness Service A")}/archive`, { archived: true });
  check("archive answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [a2.status, a2.code]);
  const d2 = await call("DELETE", `/integrations/odoo/services/${encodeURIComponent("Harness Service A")}`);
  check("delete answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [d2.status, d2.code]);
  check("the template list is exactly as before", svcBefore, await services());
  mendStore(SVC_PATH);
  const c3 = await call("POST", "/integrations/odoo/services", { name: "Harness Service C", stages });
  check("once the file can be written, a save works again (200, on disk)", [200, true],
    [c3.status, JSON.parse(fs.readFileSync(SVC_PATH, "utf8")).some((t) => t.name === "Harness Service C")]);

  console.log("== assignment templates: the main path");
  const n1 = await call("POST", "/integrations/odoo/named-templates", { name: "Harness Assignment A", stages: { "Stage one": 101 } });
  check("a template is created (200)", 200, n1.status);
  check("it is on disk", true, JSON.parse(fs.readFileSync(NAMED_PATH, "utf8")).some((t) => t.name === "Harness Assignment A"));

  console.log("== assignment templates: the write fails");
  const namedBefore = await named();
  breakStore(NAMED_PATH);
  const n2 = await call("POST", "/integrations/odoo/named-templates", { name: "Harness Assignment B", stages: {}, defaultForManagerId: 101 });
  check("create answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [n2.status, n2.code]);
  const id = n1.body.template?.id;
  const n3 = await call("PUT", `/integrations/odoo/named-templates/${id}`, { name: "Harness Assignment A2", defaultForManagerId: 101 });
  check("edit answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [n3.status, n3.code]);
  const n4 = await call("DELETE", `/integrations/odoo/named-templates/${id}`);
  check("delete answers 500 SAVE_FAILED", [500, "SAVE_FAILED"], [n4.status, n4.code]);
  check("the template list is exactly as before", namedBefore, await named());
  mendStore(NAMED_PATH);
  const n5 = await call("POST", "/integrations/odoo/named-templates", { name: "Harness Assignment C", stages: {} });
  check("once the file can be written, a save works again (200, on disk)", [200, true],
    [n5.status, JSON.parse(fs.readFileSync(NAMED_PATH, "utf8")).some((t) => t.name === "Harness Assignment C")]);

  const failed = rows.filter((ok) => !ok).length;
  console.log(`template-save-failure: ${rows.length - failed}/${rows.length} passed  (APP=${APP})`);
  exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`${e.couldNotLook ? "COULD NOT LOOK" : "HARNESS ERROR"}: ${e.message}`);
  exitCode = 2;
} finally {
  try { server?.kill(); } catch {}
  try { mock.close(); } catch {}
  await sleep(300);
  try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  process.exit(exitCode);
}
