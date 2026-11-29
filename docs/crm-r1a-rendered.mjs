// NEW CRM, ROUND 1a — RENDERED BROWSER EVIDENCE. A green build certifies nothing about render.
//
// The real server (scratch DATA_DIR, loopback Odoo mock), the real client served by Vite (JS API, inline
// proxy config: nothing is written into the tree), and headless Chrome over CDP. Sign-in is a fetch from
// this process with a synthetic fixture credential on a scratch server; the session cookie is handed to the
// browser through CDP. Every expectation is written down here, not read from the page being graded.
//
// Rows:
//   R1  the Administrator reaches the new CRM from the sidebar (the CRM app opens on it) and the topbar says so
//   R2  every vocabulary tab renders and is available (Today, Renewals and Reports since rounds 5-6); Pipeline, the default
//       since round 1b, is selected; the Clients tab is then opened for R3 and R4
//   R3  a client created through the form appears in the table with its handler and status
//   R4  LIFETIME: text typed into an open create panel survives leaving the page (to Settings, in another app)
//       and coming back through the CRM app
//   R5  a non-admin CRM holder, while rollout is admin-only, never sees the page: since round 7 retired the old
//       CRM there is no CRM app at all, and no nav item in any app it can open carries the new CRM's label or an
//       old CRM page's ("CRM Pipeline", "Activity Log", "Lost Clients")
//   R6  no uncaught exception and no console error on the page during the run
//   R7  the Roles editor's CRM note, in both variants (§12.1.5, and the role split's fix M7):
//       - a legacy row (Operations): the note that a CRM position keeps its CRM keys whatever the row says;
//       - a position row (Sr. Executive, Kozman): the note that the row is the exact grant, and New CRM shown as
//         open (the row holds crmPipeline), with no "Not in effect" warning under it.
//       Each note row reads EVERY note on the page, so a page that shows both notes fails. The wanted texts are
//       written here, not read from the vocabulary under test.
//       The position row is a fixture: one unheld position row, in the shape server/role-split.mjs writes for a
//       position nobody holds (the crm_executive template's keys, the operations row's pages and rank, stamped v1).
//       PREDICTIONS, written before the first run of these rows:
//         change tree: the three R7 rows pass.
//         base tree (a23a03c, no role split): the legacy row passes; the position-row note FAILS (the legacy note
//           shows on every row), and the position-row "open" row FAILS (New CRM is decided from allowedPages, which
//           holds no crm2, so it is off and says "Not in effect").
//         mutant q97-roles-note (docs/crm-r1a-mutants.mjs; the position guard dropped, so the legacy note shows on
//           every row, as before the fix): the position-row note row goes red; the other R rows stay green.
//   R8  the role split's fix M10: Org & Teams shows the Administrator a disabled account that has no company (the
//       fixture's #4, disabled, active before), with Enable; clicking Enable switches it back on. Graded on disk
//       (accounts.json) and by the list leaving the page.
//       PREDICTIONS, written before the first run of these rows:
//         change tree: both R8 rows pass.
//         base tree (a23a03c, no role split): both FAIL (no such list, so no row and nothing to click; the account
//           stays disabled on disk).
//         No mutant is registered for R8.
//
// IS THE SERVER OURS? (round 1a §12.1.6) The API port is checked to be silent before our server starts, and the
// server must then accept this run's sign-in (a password made fresh for each run, never printed) and name this
// run's Administrator on /me. Anything else is COULD NOT LOOK: an earlier version accepted any 401 on the port.
// Run: node docs/crm-r1a-rendered.mjs        Env: CRM_APP (app under test), CRM_SHOT (PNG path)
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const VOCAB = await import(pathToFileURL(path.join(APP, "shared", "crm-vocabulary.mjs")).href);
const L = VOCAB.CRM_LABELS;
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r1a-rendered-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
const PROFILE = path.join(SCRATCH, "chrome");
const SHOT = process.env.CRM_SHOT || path.join(SCRATCH, "crm-r1a-clients.png");
const RUN = crypto.randomBytes(4).toString("hex");
const PW = `CrmRendered-${crypto.randomBytes(9).toString("hex")}!`;   // per run, never printed
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
// Silent: nothing accepts a connection on the port.
const portSilent = (port) => new Promise((resolve) => { const c = net.connect({ host: "127.0.0.1", port }); let done = false; const end = (v) => { if (!done) { done = true; c.destroy(); resolve(v); } }; c.once("connect", () => end(false)); c.once("error", () => end(true)); c.setTimeout(1000, () => end(true)); });
const waitFor = async (predicate, label, timeout = 20000) => { const until = Date.now() + timeout; let last; while (Date.now() < until) { try { last = await predicate(); if (last) return last; } catch (error) { last = error.message; } await wait(100); } throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`); };
class Cdp { constructor(ws) { this.ws = ws; this.seq = 0; this.pending = new Map(); this.events = []; ws.addEventListener("message", (event) => { const msg = JSON.parse(event.data); if (!msg.id) { this.events.push(msg); return; } if (!this.pending.has(msg.id)) return; const p = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result || {}); }); } send(method, params = {}) { const id = ++this.seq; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); } }

const results = [];
const check = (label, expected, actual) => { const ok = JSON.stringify(expected) === JSON.stringify(actual); results.push({ label, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${label}: want=${JSON.stringify(expected)} got=${JSON.stringify(actual)}`); };

// ── fixture ────────────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const now = new Date().toISOString();
const PEOPLE = [
  { id: 1, key: "admin", name: `Harness Administrator ${RUN}`, roleKey: "admin" },
  { id: 2, key: "crmexec", name: "Harness Sr Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1 },
  { id: 3, key: "handler", name: "Harness Handler", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1 },
  // R8: disabled, with no company, active before it was disabled (the shape the role split leaves #16 in).
  { id: 4, key: "dormant", name: "Harness Dormant Account", roleKey: "employee", status: "disabled", statusBeforeDisable: "active" },
];
const email = (p) => `${p.key}.${RUN}@crm-rendered.example.test`;
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
  id: p.id, name: p.name, email: email(p), role: p.key, position: p.key, roleKey: p.roleKey,
  ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
  allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
  status: p.status || "active", ...(p.statusBeforeDisable ? { statusBeforeDisable: p.statusBeforeDisable, disabledAt: now, disabledReason: "harness" } : {}),
  passwordHash: hash(PW), createdAt: now, invitedBy: "harness" })), null, 1));
// R7's position row: one unheld position row, in the shape server/role-split.mjs writes for a position nobody holds
// (its template's keys in vocabulary order; the legacy row's pages, rank and reviewer flag; stamped v1). Written by
// hand, not by the planner, so the base tree (which has no planner) renders the same fixture.
const MODEL = await import(pathToFileURL(path.join(APP, "shared", "company-role-model.mjs")).href);
const LIVE_ROLES = JSON.parse(fs.readFileSync(path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json"), "utf8"));
const SX_TITLE = "Sr. Executive - Strategic Partnerships & Executive Office";
const SX_LABEL = `${SX_TITLE} (Kozman)`;
const opsRow = LIVE_ROLES.find((r) => r.key === "operations");
const sxActions = MODEL.CAPABILITY_KEYS.filter((k) => MODEL.ROLE_TEMPLATE_BY_KEY.crm_executive.capabilities.includes(k));
const SX_ROW = { key: "kozman.sr_executive_strategic_partnerships_and_executive_office", label: SX_LABEL,
  positionOf: { company: "kozman", title: SX_TITLE, template: "crm_executive" }, rank: opsRow.rank, allowedPages: [...(opsRow.allowedPages || [])],
  actions: sxActions, reviewer: opsRow.reviewer === true, canAssign: sxActions.includes("assignEmployees"), locked: false, protected: true, isCustom: false,
  capabilitySchemaVersion: 1 };
if (!sxActions.includes("crmPipeline")) throw new Error("fixture: the crm_executive template no longer grants crmPipeline; R7's position row would not test the open state");
fs.writeFileSync(path.join(DATA_DIR, "roles.json"), JSON.stringify([...LIVE_ROLES, SX_ROW], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: PEOPLE.length }));

// ── loopback Odoo mock ─────────────────────────────────────────────────────────────────────────────
// Named so company 1 sorts first: the Administrator's switcher opens on the first company BY NAME, and the
// handlers in this fixture are company 1 (an earlier run opened on the other company and found none).
const COMPANIES = [{ id: 1, name: "Harness A Company One", partner_id: [901, "Harness A Company One"], parent_id: false }, { id: 2, name: "Harness B Company Two", partner_id: [902, "Harness B Company Two"], parent_id: false }];
const mock = http.createServer((req, res) => { let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
  let out = [];
  try { const { params } = JSON.parse(body || "{}");
    if (params?.service === "common") out = 2;
    else { const model = params?.args?.[3]; const method = params?.args?.[4];
      if (method === "fields_get") out = {};
      else if (method === "search_count") out = 0;
      else if (model === "res.company") out = COMPANIES;
      else out = []; }
  } catch { out = []; }
  res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
}); });
let server; let vite; let browser; let cdp; let hop;
const hopState = { armed: true, sawCompanyless: false, scopedAnswered: false };
try {
  const mockPort = await freePort(); await new Promise((r) => mock.listen(mockPort, "127.0.0.1", r));
  const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${mockPort}/odoo`);
  assert.equal(new URL(ODOO_URL).hostname, "127.0.0.1", "Odoo target must be loopback");
  const apiPort = await freePort(); const API = `http://127.0.0.1:${apiPort}`;
  assert.ok(await portSilent(apiPort), `port ${apiPort} answers before our server starts: it would not be ours`);
  // No inherited proxy, and no .env: DOTENV_CONFIG_PATH names a file that does not exist in this run's scratch.
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_|ROLE_SPLIT_)/.test(k)));
  server = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: { ...baseEnv,
    NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    DATA_DIR, SESSION_DIR, API_PORT: String(apiPort), NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
    ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2", CRM_ROLLOUT: "",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://crm-rendered.example.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `${API}/auth/callback` } });
  let logs = ""; server.stdout.on("data", (d) => (logs += d)); server.stderr.on("data", (d) => (logs += d));
  await waitFor(async () => { try { const r = await fetch(`${API}/integrations/odoo/me`); return r.status === 401 || r.ok; } catch { return false; } }, "API boot");
  const signIn = async (p) => { const r = await fetch(`${API}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email(p), password: PW }) }); assert.equal(r.status, 200, `sign-in ${p.key}`); const c = (r.headers.get("set-cookie") || "").split(";")[0]; const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1) }; };
  // IS THIS OUR SERVER? It must hold this run's account (sign-in) and name this run's Administrator (/me).
  assert.ok(server.exitCode === null && !/EADDRINUSE/.test(logs), "our server is not the one answering the port");
  {
    const id = await signIn(PEOPLE[0]);
    const me = await (await fetch(`${API}/integrations/odoo/me`, { headers: { Cookie: `${id.name}=${id.value}` } })).json();
    assert.equal(me?.account?.name, PEOPLE[0].name, `/me on :${apiPort} does not name this run's Administrator`);
    console.log(`  IDENTITY  :${apiPort} holds this run's fixture and names its Administrator (pid ${server.pid})`);
  }

  const { createServer } = await import(pathToFileURL(path.join(APP, "node_modules", "vite", "dist", "node", "index.js")).href);
  const react = (await import(pathToFileURL(path.join(APP, "node_modules", "@vitejs", "plugin-react", "dist", "index.js")).href)).default;
  const vitePort = await freePort(); const ORIGIN = `http://127.0.0.1:${vitePort}`;
  // AN ORDERING HOP between Vite and the API, to make the first-load race deterministic. The stale banner was
  // seen once, by luck of timing: the page mounted before the company list arrived, sent a company-less
  // request, and that request's 400 landed AFTER the good answer. Fixed delays did not reproduce it under
  // load, so the hop orders by EVENTS: the first /data answer (it carries the company list) is held until a
  // company-less CRM request has been seen, and every company-less CRM answer is held until the first load is
  // over. Correct code never sends a company-less request, so /data is released by the harness once the CRM
  // view has mounted, and nothing is ever stale. A fallback timer only stops a hang.
  const hopPort = await freePort(); const HOP = `http://127.0.0.1:${hopPort}`;
  // Round 1a's second fix round (§12.1.6), the design round 1b reached in 7264e93. The first version released
  // every held company-less answer 50 ms after the first scoped answer, and /data 8 s after the page asked for it.
  // On a slow machine the CRM view mounted after that, already knew the company, sent no company-less request,
  // and the race never ran (round 1b measured it: with the CRM click 10 s late, the race mutants survived). Now
  // /data is released when a company-less request arrives, or by the harness once the CRM view has mounted (R1),
  // and every company-less answer is held until the FIRST LOAD IS OVER: a scoped answer has been sent and nothing
  // but the held answers has been in flight for a second. They are then released together (R2), so each lands
  // after the whole good load, whatever the machine's speed. The timers are only a net against a hang.
  // Round 1b: the firm-wide reads (the template list and the rate) never carry a company, so they are never held.
  const FIRM_WIDE = /^\/integrations\/crm\/(?:services|exchange-rate)(?:[?#]|$)/;
  const waiters = { data: [], companyless: [] };
  const release = (list) => { while (list.length) list.shift()(); };
  const HOLD_FALLBACK_MS = 60000;
  // Quiet: no request through the hop is waiting for its answer, bar the ones held on purpose, and none has
  // started or finished for `ms`.
  const traffic = { open: 0, held: 0, last: Date.now() };
  const quiet = (ms) => traffic.open - traffic.held === 0 && Date.now() - traffic.last >= ms;
  let firstData = true;
  hop = http.createServer((req, res) => {
    traffic.open += 1; traffic.last = Date.now();
    let closed = false; const closeOne = () => { if (closed) return; closed = true; traffic.open -= 1; traffic.last = Date.now(); };
    res.on("finish", closeOne); res.on("close", closeOne);
    const isCrm = req.url.startsWith("/integrations/crm/");
    // Armed only for the Administrator's first load: every non-admin request names no company (the server
    // uses the account's own), so outside that window "company-less" means nothing and nothing is held.
    const companyless = hopState.armed && isCrm && req.method === "GET" && !/[?&]companyId=/.test(req.url) && !FIRM_WIDE.test(req.url);
    const scoped = isCrm && req.method === "GET" && /[?&]companyId=/.test(req.url);
    const holdData = hopState.armed && firstData && req.url.startsWith("/integrations/odoo/data"); if (holdData) firstData = false;
    if (companyless) { hopState.sawCompanyless = true; release(waiters.data); }
    if (process.env.CRM_RENDER_DEBUG && (isCrm || req.url.startsWith("/integrations/odoo/data"))) console.log(`  hop ${Date.now() % 100000} ${req.method} ${req.url}${holdData ? " [hold data]" : ""}${companyless ? " [company-less]" : ""}`);
    const upstream = http.request(`${API}${req.url}`, { method: req.method, headers: req.headers }, (up) => {
      let sent = false;
      const send = () => {
        if (sent) return; sent = true; // released by an event OR by the fallback timer, never both
        res.writeHead(up.statusCode, up.headers); up.pipe(res);
        if (scoped) hopState.scopedAnswered = true;
      };
      const hold = (list) => {
        traffic.held += 1;
        let released = false;
        const go = () => { if (released) return; released = true; traffic.held -= 1; clearTimeout(timer); send(); };
        const timer = setTimeout(go, HOLD_FALLBACK_MS);
        list.push(go);
      };
      if (holdData && !hopState.sawCompanyless) hold(waiters.data);
      else if (companyless) hold(waiters.companyless);
      else send();
    });
    upstream.on("error", () => { res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  await new Promise((r) => hop.listen(hopPort, "127.0.0.1", r));
  const proxy = Object.fromEntries(["/integrations", "/dashboard", "/insights", "/emails", "/auth", "/nexora-ai"].map((p) => [p, { target: HOP, changeOrigin: true }]));
  // cacheDir in this run's scratch: Vite otherwise writes its dependency cache into node_modules/.vite, which
  // for a scratch copy is a junction (it failed there: ENOENT on deps_temp) and for the real tree is shared.
  vite = await createServer({ configFile: false, root: APP, cacheDir: path.join(SCRATCH, "vite-cache"), plugins: [react()], logLevel: "error", server: { host: "127.0.0.1", port: vitePort, strictPort: true, proxy,
    // The mutation runner serves a scratch COPY whose node_modules is a junction to the real tree; Vite
    // resolves it to its real path, outside the root, and would refuse to serve it. Test-only config.
    fs: { strict: false } } });
  await vite.listen();

  const chrome = [process.env.CHROME_BIN, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].filter(Boolean).find(fs.existsSync);
  assert.ok(chrome, "Chrome or Edge is required");
  const debugPort = await freePort();
  browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-sync", "--disable-extensions", "--no-first-run", "--remote-allow-origins=*", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${PROFILE}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  const target = await waitFor(async () => { const rows = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); return rows.find((r) => r.type === "page" && r.webSocketDebuggerUrl); }, "Chrome target");
  const ws = new WebSocket(target.webSocketDebuggerUrl); await once(ws, "open"); cdp = new Cdp(ws);
  await cdp.send("Page.enable"); await cdp.send("Runtime.enable"); await cdp.send("Network.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression) => { const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const js = JSON.stringify;
  const clickText = (text, scope = "button") => evaluate(`(() => { const el = [...document.querySelectorAll(${js(scope)})].find((e) => e.textContent.trim() === ${js(text)}); if (!el) return false; el.click(); return true; })()`);
  const typeInto = async (selector, text) => { await evaluate(`document.querySelector(${js(selector)}).focus()`); await cdp.send("Input.insertText", { text }); };
  const openAs = async (person) => {
    await cdp.send("Network.clearBrowserCookies");
    const cookie = await signIn(person);
    await cdp.send("Network.setCookie", { name: cookie.name, value: cookie.value, url: ORIGIN });
    await cdp.send("Page.navigate", { url: `${ORIGIN}/` });
    try {
      await waitFor(() => evaluate("!!document.querySelector('nav') && !!document.querySelector('.topbar h1')"), `app shell for ${person.key}`, 45000);
    } catch (error) {
      const seen = await evaluate("JSON.stringify({ url: location.href, overlay: [...document.querySelectorAll('vite-error-overlay')].map((x) => (x.shadowRoot ? x.shadowRoot.textContent : x.textContent).slice(0, 600)), body: document.body ? document.body.innerText.slice(0, 400) : null })").catch((e) => e.message);
      throw new Error(`${error.message}; page=${seen}`);
    }
  };
  const h1 = () => evaluate("document.querySelector('.topbar h1')?.textContent.trim()");

  // R1 — the Administrator: the CRM app in the sidebar opens on the new CRM.
  await openAs(PEOPLE[0]);
  await waitFor(() => clickText("CRM"), "CRM app button");
  await waitFor(async () => (await h1()) === L.title, "new CRM title", 15000).catch(() => {});
  // The CRM view has mounted. A correct view is waiting for the company and has sent nothing; a view without the
  // guard has already sent its company-less request, which released /data itself. Release it now, by this event.
  await wait(3000); release(waiters.data);
  check("R1 Administrator lands on the new CRM from the sidebar", L.title, await h1());

  // R2 — tabs.
  // Rounds 2-3 append Handover and Workload, so the count follows the vocabulary (the Administrator sees every tab).
  await waitFor(() => evaluate(`document.querySelectorAll('.crm2-page .insights-tab').length === ${VOCAB.CRM_TABS.length}`), "every vocabulary tab").catch(() => {});
  check("R2 tabs rendered, in order", VOCAB.CRM_TABS.map((t) => L[t.labelKey]), await evaluate("[...document.querySelectorAll('.crm2-page .insights-tab')].map((b) => b.textContent.trim())"));
  // Round 1b made Pipeline available and the default tab; this row was "only Clients is available" in 1a.
  // Rounds 2-3 make Engagements available and add Handover and Workload. Rounds 5-6 make Today, Renewals and
  // Reports available, so every tab is (in the vocabulary's order).
  check("R2 every tab is available", [L.tabToday, L.tabPipeline, L.tabRenewals, L.tabEngagements, L.tabClients, L.tabReports, L.tabHandover, L.tabWorkload], await evaluate("[...document.querySelectorAll('.crm2-page .insights-tab:not([disabled])')].map((b) => b.textContent.trim())"));
  check("R2 Pipeline is selected", L.tabPipeline, await evaluate("document.querySelector('.crm2-page .insights-tab.on')?.textContent.trim()"));
  // First load settles with NO error banner. A company-less first request used to answer 400 late and
  // overwrite the good answer, leaving "choose a company first" on screen (seen in the first screenshot).
  // The first load is over when a scoped answer has been sent and the hop has been quiet for a second. Only then
  // are the held company-less answers released, together, so each lands after every part of the good load.
  await waitFor(() => hopState.scopedAnswered && quiet(1000), "the company-scoped first load", 30000).catch(() => {});
  hopState.armed = false;
  release(waiters.companyless);
  await waitFor(() => traffic.held === 0 && quiet(500), "the held answers delivered", 10000).catch(() => {});
  // Round 1b: Pipeline is the default tab, and each tab renders only its OWN error banner. The Clients list
  // still loads at mount (whatever tab shows), so a stale answer there is invisible until the Clients tab is
  // opened. Both tabs are checked: the Pipeline banner here, the Clients banner after switching (the switch
  // reloads nothing; the Clients state is the one written at mount).
  check("R2 first load shows no error banner (Pipeline tab)", [], await evaluate("[...document.querySelectorAll('.crm2-page .crm2-error')].map((e) => e.textContent.trim())"));
  await waitFor(() => clickText(L.tabClients, ".crm2-page .insights-tab"), "Clients tab");
  await waitFor(() => evaluate(`document.querySelector('.crm2-page .insights-tab.on')?.textContent.trim() === ${js(L.tabClients)}`), "Clients tab selected");
  check("R2 first load shows no error banner (Clients tab)", [], await evaluate("[...document.querySelectorAll('.crm2-page .crm2-error')].map((e) => e.textContent.trim())"));

  // R3 — create through the form.
  await waitFor(() => clickText(` ${L.newClient}`.trim()), "New client button").catch(async () => { await clickText(L.newClient); });
  await waitFor(() => evaluate("!!document.querySelector('.crm2-panel input.crm-form-input')"), "create panel");
  await typeInto(".crm2-panel input.crm-form-input", "Harness Rendered Client");
  await waitFor(() => evaluate("document.querySelectorAll('.crm2-panel select option').length >= 2"), "handler options");
  await evaluate(`(() => { const s = document.querySelector('.crm2-panel select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, '3'); s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
  await wait(700); // the search debounce runs; nothing to wait on that the user could see besides the hint
  await waitFor(() => clickText(L.create), "Create button");
  await waitFor(() => evaluate(`[...document.querySelectorAll('.crm2-table .lost-table-row')].some((r) => r.textContent.includes('Harness Rendered Client'))`), "created row", 15000).catch(() => {});
  check("R3 created client row: name, status, handler", ["Harness Rendered Client", L.statusProspect, "Harness Handler"],
    await evaluate(`(() => { const r = [...document.querySelectorAll('.crm2-table .lost-table-row')].find((x) => x.textContent.includes('Harness Rendered Client')); if (!r) return null; const c = [...r.children].map((x) => x.textContent.trim()); return [c[0], c[1], c[2]]; })()`));
  const onDisk = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "crm-records.json"), "utf8"));
  check("R3 the record is on disk, in company 1, handled by account 3", [1, "Harness Rendered Client", 1, 3], [onDisk.length, onDisk[0]?.name, onDisk[0]?.companyId, onDisk[0]?.clientHandlerAccountId]);

  // R4 — lifetime: an open, half-typed create panel survives navigation.
  await waitFor(() => clickText(L.newClient), "New client button again").catch(() => {});
  await waitFor(() => evaluate("!!document.querySelector('.crm2-panel input.crm-form-input')"), "create panel again");
  await typeInto(".crm2-panel input.crm-form-input", "Harness Half Typed");
  // Leave through the app switcher to a page of ANOTHER app (Administration, then Settings, as R7 does below;
  // round 7 retired the old CRM page this row used to leave to), which UNMOUNTS the view, then come back through
  // the CRM app. The leave is asserted by the view being GONE from the DOM, not only by a title: an earlier draft
  // of this row clicked a button that did not exist, never left, and the survival row below passed vacuously.
  const switchApp = async (name) => {
    await evaluate("document.querySelector('.nav-appswitch-btn')?.click(), true");
    await waitFor(() => clickText(name, ".app-grid-tile"), `app tile ${name}`, 10000);
  };
  await switchApp("Administration").catch(() => {});
  await waitFor(() => clickText("Settings", ".nav-apppages button"), "leave to Settings", 10000).catch(() => {});
  await waitFor(async () => (await h1()) === "Settings", "left the new CRM", 10000).catch(() => {});
  const leftTo = [await h1(), await evaluate("!!document.querySelector('.crm2-page')")];
  await switchApp("CRM").catch(() => {});
  await waitFor(async () => (await h1()) === L.title, "back on the new CRM", 10000).catch(() => {});
  check("R4 left the page (the view unmounted), then came back", [["Settings", false], L.title], [leftTo, await h1()]);
  check("R4 the half-typed name survived the round trip", "Harness Half Typed", await evaluate("document.querySelector('.crm2-panel input.crm-form-input')?.value ?? null"));

  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(SHOT, Buffer.from(shot.data, "base64"));
  console.log(`  screenshot: ${SHOT}`);

  // R7 — the Roles editor's CRM note. The texts are the contract's, written here: comparing with the vocabulary
  // would pass on a tree whose vocabulary said the wrong thing. Every note on the page is read, so two notes fail.
  const LEGACY_NOTE = "CRM positions hold these through their position, whatever this row says. To take them from one person, deny them in that person's capabilities on the Organisation page.";
  const POSITION_NOTE = "This position's CRM access is exactly what is ticked here; unticking removes it from everyone in this position.";
  const notes = () => evaluate("[...document.querySelectorAll('[data-crm-position-note]')].map((e) => e.textContent.trim())");
  const openRow = (label) => waitFor(() => evaluate(`(() => { const r = [...document.querySelectorAll('.role-row')].find((x) => x.querySelector('strong')?.textContent.trim() === ${js(label)}); const b = r?.querySelector('.link-btn'); if (!b) return false; b.click(); return true; })()`), `edit the ${label} row`, 15000).catch(() => {});
  await evaluate("document.querySelector('.nav-appswitch-btn')?.click(), true");
  await waitFor(() => clickText("Administration", ".app-grid-tile"), "Administration app", 10000).catch(() => {});
  await waitFor(() => clickText("Settings", ".nav-apppages button"), "Settings nav", 10000).catch(() => {});
  // A legacy row: Operations.
  await openRow("Operations");
  await waitFor(() => evaluate("!!document.querySelector('[data-crm-position-note]')"), "the CRM note", 8000).catch(() => {});
  check("R7 legacy row (Operations): the note says a CRM position keeps its CRM keys whatever the row says", [LEGACY_NOTE], await notes());
  await clickText("Cancel");
  await waitFor(() => evaluate("!document.querySelector('.crm-modal')"), "the Operations editor closed", 8000).catch(() => {});
  // A position row: the Sr. Executive at Kozman, which holds crmPipeline.
  await openRow(SX_LABEL);
  await waitFor(async () => (await evaluate("document.querySelector('.crm-modal-title')?.textContent || ''")).includes(SX_TITLE)
    && (await evaluate("!!document.querySelector('[data-crm-position-note]')")), "the position row's editor", 8000).catch(() => {});
  check("R7 position row (Sr. Executive, Kozman): the note says the row is the exact grant", [POSITION_NOTE], await notes());
  check("R7 position row: New CRM shows as open (the row holds crmPipeline), with no \"Not in effect\" warning under it", ["open", []],
    await evaluate(`(() => { const g = document.querySelector('[data-crm-position-note]')?.closest('.role-perm-group'); if (!g) return null;
      return [g.classList.contains('on') ? "open" : "off", [...g.querySelectorAll('.role-perm-warn:not([data-crm-position-note])')].map((e) => e.textContent.trim())]; })()`));
  await clickText("Cancel");

  // R8 — Org & Teams: the disabled account with no company, and its Enable button (the role split's fix M10).
  const dormant = PEOPLE.find((p) => p.key === "dormant");
  const dormantRow = `[...document.querySelectorAll('[data-disabled-companyless] .org-account-row')].find((r) => r.querySelector('strong')?.textContent.trim() === ${js(dormant.name)})`;
  await waitFor(() => clickText("Org & Teams", ".nav-apppages button"), "Org & Teams nav", 10000).catch(() => {});
  await waitFor(() => evaluate(`!!(${dormantRow})`), "the disabled, company-less list", 10000).catch(() => {});
  check("R8 Org & Teams shows the Administrator a disabled account with no company, with Enable", [dormant.name, "Disabled", ["Enable"]],
    await evaluate(`(() => { const r = ${dormantRow}; if (!r) return null; return [r.querySelector('strong').textContent.trim(), r.querySelector('.acct-status')?.textContent.trim() ?? null, [...r.querySelectorAll('button')].map((b) => b.textContent.trim())]; })()`));
  await evaluate(`(() => { const b = [...((${dormantRow})?.querySelectorAll('button') || [])].find((x) => x.textContent.trim() === "Enable"); if (b) b.click(); return !!b; })()`);
  await waitFor(() => evaluate("!document.querySelector('[data-disabled-companyless]')"), "the list to leave the page", 10000).catch(() => {});
  const storedStatus = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8")).find((a) => a.id === dormant.id)?.status ?? null; } catch (e) { return `unreadable: ${e.message}`; } };
  check("R8 Enable switches it back on: accounts.json says active, and the list has left the page", ["active", false],
    [storedStatus(), await evaluate("!!document.querySelector('[data-disabled-companyless]')")]);

  // R5 — a non-admin CRM holder while rollout is admin-only (CRM_ROLLOUT is empty above). Round 7 retired the old
  // CRM, so until the switch this account has no CRM app at all (it used to open on the old CRM). Every app the
  // account can open is walked through the app switcher, so the label rows are measured over every page button it
  // could reach, not over the landing page alone; the app count guards the walk against running over nothing.
  await openAs(PEOPLE[1]);
  // The page's label is "CRM", the same text as its app's, so a nav button's text no longer says which of the two
  // it is. Each button is read with its kind: the app switcher and its tiles are apps, and so is the page list while
  // no app is open (it then lists the apps; the topbar shows an app crumb only while one is open). Every other nav
  // button is a page. The app row reads the apps and the new label row reads the pages; the old-label row reads all.
  const navButtons = () => evaluate(`(() => { const appOpen = !!document.querySelector('.topbar .topcrumb');
    return [...document.querySelectorAll('nav button, .nav-item')].map((b) => ({ text: b.textContent.trim(),
      app: b.matches('.nav-appswitch-btn, .app-grid-tile') || (!appOpen && !!b.closest('.nav-apppages')) })); })()`);
  const seenLabels = new Set(); const appLabels = new Set(); const pageLabels = new Set();
  const see = async () => { for (const b of await navButtons()) { seenLabels.add(b.text); (b.app ? appLabels : pageLabels).add(b.text); } };
  await see();
  await evaluate("document.querySelector('.nav-appswitch-btn')?.click(), true");
  const tiles = await waitFor(async () => { const t = await evaluate("[...document.querySelectorAll('.app-grid-tile')].map((b) => b.textContent.trim())"); return t.length ? t : null; }, "app tiles (non-admin)", 10000).catch(() => []);
  for (const tile of tiles) {
    await evaluate("document.querySelector('.app-grid-pop') ? true : (document.querySelector('.nav-appswitch-btn')?.click(), true)");
    await waitFor(() => clickText(tile, ".app-grid-tile"), `app ${tile} (non-admin)`, 10000).catch(() => {});
    await wait(300);
    await see();
  }
  check("R5 non-admin: apps to open, none of them the CRM app", [true, false], [tiles.length > 0, tiles.includes("CRM") || appLabels.has("CRM")]);
  check("R5 non-admin: no nav item carries an old CRM page's label", [], ["CRM Pipeline", "Activity Log", "Lost Clients"].filter((label) => seenLabels.has(label)));
  check("R5 non-admin: no nav item carries the new CRM label", false, pageLabels.has(L.navLabel));

  // R6 — the page raised nothing.
  const exceptions = cdp.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text);
  const consoleErrors = cdp.events.filter((e) => e.method === "Runtime.consoleAPICalled" && e.params?.type === "error").map((e) => (e.params.args || []).map((a) => a.value ?? a.description).join(" "));
  check("R6 no uncaught exception", [], exceptions);
  check("R6 no console error", [], consoleErrors.filter((m) => !/Failed to load resource|favicon/i.test(String(m))));
} catch (error) {
  console.error("COULD NOT LOOK:", error?.stack || error); process.exitCode = 2;
} finally {
  try { cdp?.ws?.close(); } catch {}
  try { await vite?.close(); } catch {}
  for (const child of [browser, server]) if (child && !child.killed) { child.kill("SIGTERM"); await Promise.race([once(child, "exit"), wait(1500)]).catch(() => {}); }
  try { mock.close(); } catch {}
  try { hop?.close(); } catch {}
  if (!process.env.CRM_SHOT) { try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch {} }
  else { try { fs.rmSync(path.join(SCRATCH, "chrome"), { recursive: true, force: true }); } catch {} }
}
const failed = results.filter((r) => !r.ok).length;
console.log(`CRM r1a rendered: ${results.length - failed}/${results.length} passed`);
if (process.exitCode !== 2) process.exitCode = failed ? 1 : 0;
