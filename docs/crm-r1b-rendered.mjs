// NEW CRM, ROUND 1b — RENDERED BROWSER EVIDENCE (contract docs/branches/t1-new-crm-r1b.md §1.10, §1.12 item 3).
//
// The real server (scratch DATA_DIR, loopback Odoo mock), the real client served by Vite (JS API, inline
// config: nothing is written into the tree), and headless Chrome over CDP. Sign-in is a fetch from this process
// with a synthetic fixture credential on a scratch server; the cookie is handed to the browser through CDP.
// Every expectation is written down here, not read from the page being graded.
//
// Fixture: three synthetic service templates with ids and CRM fields; two clients (one Dubai); one opportunity
// whose stage was set 20 days ago (stalled); for rounds 2-3, one Won recurring opportunity for the Dubai client
// whose term starts this month; and, for rounds 5-6, a third client (not Dubai) with one active recurring retainer
// and no opportunity, inside its notice window. Everything else is created through the page.
//
// Rows (P15-P20 run after P7 and before P8; P20 ends back on the Pipeline tab, where P8 then also shows the signed
// card left the board):
//   P1  the Administrator lands on the new CRM: Today, Pipeline, Renewals, Engagements, Clients, Reports, Handover
//       and Workload available, Pipeline selected
//   P2  four columns in order with their exit hints; the seeded stalled card sits in Assessment, marked stalled
//   P3  a lead for an EXISTING client, through the lookup: one card in New, LE per month
//   P4  a lead for a NEW client created inside the lead panel (Dubai): the currency is pre-set to AED (Q88)
//   P5  totals with no rate: EGP and AED shown separately, with the note
//   P6  Settings → CRM sets the rate and its date; the pipeline total converts AED and names the rate and date
//   P7  the family pills and the search filter the cards, and the column totals follow the filter
//   P8  Move → Won asks for the term; the card lands in Won showing it
//   P9  Lost with Other and no note is refused with the server's message; with a note it leaves the board;
//       Show lost lists it with its reason; Reopen with a note puts it back at its last stage
//   P10 LIFETIME: a half-typed lead survives leaving the page and coming back
//   P11 no uncaught exception and no console error during the run
//   P12 phone width: the page does not overflow; the board scrolls inside its own box
//   P13 Settings: a refused template delete shows the server's refusal
//   P14 Settings: a new template appears in Settings → CRM without a reload
//   P15 Start work on the seeded Won card: it stays in Won, tagged Work started, with no Start work button left
//   P16 the Engagements tab: the row is unsigned for 0 days; the unsigned exposure is its annual value
//   P17 signed from the Engagements row through the sign dialog: the chip turns Active, and back on Pipeline the
//       card has left the board
//   P18 the Today tab: four figure tiles, one row per digest item, no error
//   P19 the Renewals tab: the seeded retainer, in the notice window, is reviewed, proposed and renewed through its
//       dialogs (the renew dialog shows the next term's dates as the server sent them); it leaves the notice window
//       and its next term is listed under Watching; lapsed early from that Watching row, it leaves Watching
//   P20 the Reports tab: lost and lapsed are separate panels; the Dubai section lists the Dubai client signed in P17
//       as current and the Dubai client created in P4 as prospective; then back on the Pipeline tab
//   (Round 8, ticket 1894; P21-P22 run after P12 and before P11, on Settings → CRM, with the section's services answer
//   held in the browser through CDP Fetch)
//   P21 both CRM fields of the P14 template saved while a reload is held; the held (older) answer delivered; then only
//       the suggested type saved: the file keeps both fields and the row shows them
//   P22 a reload started while an older one is held (a template created meanwhile) wins: the older answer, delivered
//       last, does not unlist the new template or change P21's row
//   (P23-P25 run after P22 and before P11.)
//   P23 ticket 1898: a rate save that fails with no refusal text shows the save's own error, not "could not be loaded"
//   P24 ticket 1897: the rate and the renewal settings saved while a reload of each is held; the held (older) answers
//       delivered: the saved values stay on screen, and the next rate save goes through (no version conflict)
//   P25 ticket 1908: with the CRM app open, "CRM" is named once (the app switcher), not again as its one page
// Run: node docs/crm-r1b-rendered.mjs        Env: CRM_APP (app under test), CRM_SHOT (PNG path)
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
const label = (list, key) => (VOCAB[list] || []).find((x) => x.key === key)?.label ?? `(no ${list}.${key})`;
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r1b-rendered-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
const PROFILE = path.join(SCRATCH, "chrome");
const SHOT = process.env.CRM_SHOT || path.join(SCRATCH, "crm-r1b-pipeline.png");
const PW = "CrmRendered-1b-2026!";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const waitFor = async (predicate, what, timeout = 20000) => { const until = Date.now() + timeout; let last; while (Date.now() < until) { try { last = await predicate(); if (last) return last; } catch (error) { last = error.message; } await wait(100); } throw new Error(`Timed out waiting for ${what}; last=${JSON.stringify(last)}`); };
class Cdp { constructor(ws) { this.ws = ws; this.seq = 0; this.pending = new Map(); this.events = []; ws.addEventListener("message", (event) => { const msg = JSON.parse(event.data); if (!msg.id) { this.events.push(msg); return; } if (!this.pending.has(msg.id)) return; const p = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result || {}); }); } send(method, params = {}) { const id = ++this.seq; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); } }

const results = [];
const check = (name, expected, actual) => { const ok = JSON.stringify(expected) === JSON.stringify(actual); results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}: want=${JSON.stringify(expected)} got=${JSON.stringify(actual)}`); };

// ── fixture ────────────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const now = new Date();
const iso = (daysAgo) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString();
// Rounds 5-6: months in UTC, like the seeded Won term below. The retainer's margins hold on any day of the month.
const utcMonth = now.toISOString().slice(0, 7);
const ymAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const monthEnd = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
const DUNE = "Harness Dune Retainer";
const DUNE_TERM = { start: ymAdd(utcMonth, -10), months: 12 };
const PEOPLE = [
  { id: 1, key: "admin", name: "Harness Administrator", roleKey: "admin" },
  { id: 2, key: "crmexec", name: "Harness Sr Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1 },
  { id: 3, key: "handler", name: "Harness Handler", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1 },
];
const email = (p) => `${p.key}@crm-rendered-1b.example.test`;
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
  id: p.id, name: p.name, email: email(p), role: p.key, position: p.key, roleKey: p.roleKey,
  ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
  allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
  status: "active", passwordHash: hash(PW), createdAt: now.toISOString(), invitedBy: "harness" })), null, 1));
fs.copyFileSync(path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json"), path.join(DATA_DIR, "roles.json"));
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: 3 }));
const T = { vat: `tpl_${"a".repeat(32)}`, payroll: `tpl_${"b".repeat(32)}`, audit: `tpl_${"c".repeat(32)}` };
const tpl = (id, name, family, suggestedType) => ({ id, name, builtin: false, archived: false, crm: { family, suggestedType },
  stages: { "Harness Stage": [{ name: "Harness task", requires: "message" }] } });
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  tpl(T.vat, "Harness VAT Service", "tax", "recurring"),
  tpl(T.payroll, "Harness Payroll Setup", "payroll", "one_time"),
  tpl(T.audit, "Harness Audit Review", "audit", "one_time"),
], null, 1));
const client = (id, name, dubai) => ({ kind: "client", id, companyId: 1, name, nameKey: name.toLowerCase(), dubai, clientHandlerAccountId: 3,
  odooPartnerId: null, archived: false, version: 1, createdAt: iso(30), createdByAccountId: 1, updatedAt: iso(30), updatedByAccountId: 1 });
fs.writeFileSync(path.join(DATA_DIR, "crm-records.json"), JSON.stringify([
  client(1, "Harness Rendered Client", false),
  client(2, "Harness Gulf Client", true),
  { kind: "opportunity", id: 3, companyId: 1, clientId: 1, templateId: T.audit, batchId: 3, source: "referral",
    sale: { type: "one_time", basis: "total", amount: 60000, currency: "EGP" }, stage: "assessment", term: null, lost: null,
    existingAtCreation: false, history: [{ event: "created", stage: "new", at: iso(25), byAccountId: 1 }, { event: "moved", stage: "assessment", at: iso(20), byAccountId: 1 }],
    version: 2, createdAt: iso(25), createdByAccountId: 1, updatedAt: iso(20), updatedByAccountId: 1 },
  // Rounds 2-3 (P15-P17): a Won recurring deal for the Dubai client. Client 2, not client 1: P3 creates the
  // client 1 × VAT pair, which a second open opportunity would refuse. The term starts in the current month, so
  // once signed the engagement is neither overdue nor due for renewal, and its chip reads Active.
  { kind: "opportunity", id: 4, companyId: 1, clientId: 2, templateId: T.vat, batchId: 4, source: "referral",
    sale: { type: "recurring", basis: "per_month", amount: 1000, currency: "EGP" }, stage: "won", term: { start: now.toISOString().slice(0, 7), months: 12 }, lost: null,
    existingAtCreation: false, history: [{ event: "created", stage: "new", at: iso(10), byAccountId: 1 }, { event: "moved", stage: "won", at: iso(5), byAccountId: 1 }],
    version: 2, createdAt: iso(10), createdByAccountId: 1, updatedAt: iso(5), updatedByAccountId: 1 },
  // Rounds 5-6 (P18-P20): a retainer with no opportunity (so no card on the board, and nothing on clients 1-2) and no
  // handover, ten months into a twelve-month term with a 90-day notice: in the notice window on any day of the month.
  client(5, DUNE, false),
  { kind: "engagement", id: 6, companyId: 1, clientId: 5, opportunityId: null, templateId: T.vat,
    sale: { type: "recurring", basis: "per_month", amount: 2000, currency: "EGP" }, term: { ...DUNE_TERM }, state: "active",
    workStartedAt: null, workStartedByAccountId: null, signedAt: iso(300), signedByAccountId: 1, depositReceived: null, noticeDays: 90,
    completedAt: null, completedByAccountId: null, cancelled: null, followUp: null, handover: null,
    version: 1, createdAt: iso(300), createdByAccountId: 1, updatedAt: iso(300), updatedByAccountId: 1 },
], null, 1));
fs.writeFileSync(path.join(DATA_DIR, "crm-sequence.json"), JSON.stringify({ highWater: 6 }));

// ── loopback Odoo mock ─────────────────────────────────────────────────────────────────────────────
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
let server; let vite; let browser; let cdp;
try {
  const mockPort = await freePort(); await new Promise((r) => mock.listen(mockPort, "127.0.0.1", r));
  const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${mockPort}/odoo`);
  assert.equal(new URL(ODOO_URL).hostname, "127.0.0.1", "Odoo target must be loopback");
  assert.ok(!fs.existsSync(path.join(APP, ".env")), "no .env may exist in the app root");
  const apiPort = await freePort(); const API = `http://127.0.0.1:${apiPort}`;
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(https?|all|no)_proxy$/i.test(k) || k === "PORT") delete env[k];
  server = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: { ...env,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), NO_PROXY: "127.0.0.1,localhost",
    DATA_DIR, SESSION_DIR, API_PORT: String(apiPort), NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
    ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2", CRM_ROLLOUT: "",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://crm-rendered-1b.example.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `${API}/auth/callback` } });
  let logs = ""; server.stdout.on("data", (d) => (logs += d)); server.stderr.on("data", (d) => (logs += d));
  await waitFor(async () => { try { const r = await fetch(`${API}/integrations/odoo/me`); return r.status === 401 || r.ok; } catch { return false; } }, "API boot");
  assert.ok(/\[crm\] store=ready records=6 highWater=6/.test(logs), `the seeded CRM store loaded:\n${logs.split("\n").filter((l) => l.includes("[crm]")).join("\n")}`);
  const signIn = async (p) => { const r = await fetch(`${API}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email(p), password: PW }) }); assert.equal(r.status, 200, `sign-in ${p.key}`); const c = (r.headers.get("set-cookie") || "").split(";")[0]; const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1) }; };

  const { createServer } = await import(pathToFileURL(path.join(APP, "node_modules", "vite", "dist", "node", "index.js")).href);
  const react = (await import(pathToFileURL(path.join(APP, "node_modules", "@vitejs", "plugin-react", "dist", "index.js")).href)).default;
  const vitePort = await freePort(); const ORIGIN = `http://127.0.0.1:${vitePort}`;
  const proxy = Object.fromEntries(["/integrations", "/dashboard", "/insights", "/emails", "/auth", "/nexora-ai"].map((p) => [p, { target: API, changeOrigin: true }]));
  vite = await createServer({ configFile: false, root: APP, cacheDir: path.join(SCRATCH, "vite-cache"), plugins: [react()], logLevel: "error",
    server: { host: "127.0.0.1", port: vitePort, strictPort: true, proxy, fs: { strict: false } } });
  await vite.listen();

  const chrome = [process.env.CHROME_BIN, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].filter(Boolean).find(fs.existsSync);
  assert.ok(chrome, "Chrome or Edge is required");
  const debugPort = await freePort();
  browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-sync", "--disable-extensions", "--no-first-run", "--remote-allow-origins=*", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${PROFILE}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  const target = await waitFor(async () => { const rows = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); return rows.find((r) => r.type === "page" && r.webSocketDebuggerUrl); }, "Chrome target");
  const ws = new WebSocket(target.webSocketDebuggerUrl); await once(ws, "open"); cdp = new Cdp(ws);
  await cdp.send("Page.enable"); await cdp.send("Runtime.enable"); await cdp.send("Network.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression) => { const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const js = JSON.stringify;
  const clickText = (text, scope = "button") => evaluate(`(() => { const el = [...document.querySelectorAll(${js(scope)})].find((e) => e.textContent.trim() === ${js(text)} && !e.disabled); if (!el) return false; el.click(); return true; })()`);
  const typeInto = async (selector, text) => { await evaluate(`document.querySelector(${js(selector)}).focus()`); await cdp.send("Input.insertText", { text }); };
  // React-controlled inputs and selects: set through the native setter, then fire the event React listens to.
  const setValue = (selector, value, event = "input") => evaluate(`(() => { const el = document.querySelector(${js(selector)}); if (!el) return false;
    const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${js(value)}); el.dispatchEvent(new Event(${js(event)}, { bubbles: true })); return el.value; })()`);
  const openAs = async (person) => {
    await cdp.send("Network.clearBrowserCookies");
    const cookie = await signIn(person);
    await cdp.send("Network.setCookie", { name: cookie.name, value: cookie.value, url: ORIGIN });
    await cdp.send("Page.navigate", { url: `${ORIGIN}/` });
    await waitFor(() => evaluate("!!document.querySelector('nav') && !!document.querySelector('.topbar h1')"), `app shell for ${person.key}`, 45000);
  };
  const h1 = () => evaluate("document.querySelector('.topbar h1')?.textContent.trim()");
  // Apps are reached through the switcher: its button names the active app; its grid lists them all.
  const openApp = async (name) => {
    await evaluate("document.querySelector('.nav-appswitch-btn')?.click(), true");
    await waitFor(() => clickText(name, ".app-grid-tile"), `app tile ${name}`, 10000);
  };
  const column = (stageKey) => `.crm2-col[data-stage=${js(stageKey)}]`;
  const cardsIn = (stageKey) => evaluate(`[...document.querySelectorAll(${js(`${column(stageKey)} .crm2-card`)})].map((c) => c.querySelector('.crm2-card-who').firstChild.textContent.trim() + " | " + c.querySelector('.crm2-card-svc').firstChild.textContent.trim())`);
  const cardText = (name, part) => evaluate(`(() => { const c = [...document.querySelectorAll('.crm2-card')].find((x) => x.querySelector('.crm2-card-who').textContent.includes(${js(name)})); return c ? c.querySelector(${js(part)})?.textContent.trim() ?? null : null; })()`);
  const columnTotal = (stageKey) => evaluate(`document.querySelector(${js(`${column(stageKey)} .crm2-col-fig .crm2-money`)})?.textContent.trim() ?? null`);
  const errors = () => evaluate("[...document.querySelectorAll('.crm2-page .crm2-error')].map((e) => e.textContent.trim())");
  const L_egp = label("CRM_CURRENCIES", "EGP"); const L_aed = label("CRM_CURRENCIES", "AED");

  // P1 — landing.
  await openAs(PEOPLE[0]);
  await waitFor(() => clickText("CRM"), "CRM app button");
  await waitFor(async () => (await h1()) === L.title, "new CRM title", 15000).catch(() => {});
  check("P1 Administrator lands on the new CRM", L.title, await h1());
  // Rounds 2-3 append Handover and Workload, so the count follows the vocabulary (the Administrator sees every tab).
  // Rounds 5-6 make Today, Renewals and Reports available.
  await waitFor(() => evaluate(`document.querySelectorAll('.crm2-page .insights-tab').length === ${VOCAB.CRM_TABS.length}`), "every vocabulary tab").catch(() => {});
  check("P1 available tabs", [L.tabToday, L.tabPipeline, L.tabRenewals, L.tabEngagements, L.tabClients, L.tabReports, L.tabHandover, L.tabWorkload],
    await evaluate("[...document.querySelectorAll('.crm2-page .insights-tab:not([disabled])')].map((b) => b.textContent.trim())"));
  check("P1 Pipeline is selected", L.tabPipeline, await evaluate("document.querySelector('.crm2-page .insights-tab.on')?.textContent.trim()"));

  // P2 — the board.
  await waitFor(() => evaluate("document.querySelectorAll('.crm2-col').length === 4 && document.querySelectorAll('.crm2-card').length >= 1"), "board with the seeded card", 20000).catch(() => {});
  check("P2 four columns in order", VOCAB.CRM_STAGES.map((s) => s.label), await evaluate("[...document.querySelectorAll('.crm2-col .crm2-col-name')].map((e) => e.textContent.trim())"));
  check("P2 exit hints", VOCAB.CRM_STAGES.map((s) => VOCAB.CRM_STAGE_HINTS[s.key]), await evaluate("[...document.querySelectorAll('.crm2-col .crm2-col-hint')].map((e) => e.textContent.trim())"));
  check("P2 the seeded card is in Assessment", ["Harness Rendered Client | Harness Audit Review"], await cardsIn("assessment"));
  check("P2 it is marked stalled, 20 days in stage", [true, L.daysShort(20)], await evaluate(`(() => { const a = document.querySelector('.crm2-card .crm2-age'); return a ? [a.classList.contains('stalled'), a.textContent.trim()] : null; })()`));
  check("P2 first load shows no error", [], await errors());

  // P3 — a lead for an existing client.
  await waitFor(() => clickText(L.newLead), "New lead button");
  await waitFor(() => evaluate("!!document.querySelector('.crm2-lead input.crm-form-input')"), "lead panel");
  await typeInto(".crm2-lead input.crm-form-input", "Harness Rendered");
  await waitFor(() => clickText("Harness Rendered Client", ".crm2-lookup button"), "lookup result", 10000);
  await waitFor(() => clickText("Harness VAT Service", ".crm2-chip"), "VAT chip");
  await setValue(".crm2-sale-row select:nth-of-type(2)", "per_month", "change");
  await setValue(".crm2-sale-row input", "1000");
  await waitFor(() => clickText(L.leadCreate), "Create lead");
  await waitFor(async () => (await cardsIn("new")).length === 1, "the new card", 10000).catch(() => {});
  check("P3 one card in New", ["Harness Rendered Client | Harness VAT Service"], await cardsIn("new"));
  check("P3 its value", `${L_egp} 1,000 ${label("CRM_BASES", "per_month")}`, await cardText("Harness Rendered Client", ".crm2-card-val") === null ? null
    : await evaluate(`[...document.querySelectorAll(${js(`${column("new")} .crm2-card-val`)})][0]?.textContent.trim()`));

  // P4 — a lead for a new Dubai client, created inside the panel.
  await waitFor(() => clickText(L.newLead), "New lead button (2)");
  await waitFor(() => evaluate("!!document.querySelector('.crm2-lead input.crm-form-input')"), "lead panel (2)");
  await typeInto(".crm2-lead input.crm-form-input", "Harness Brand New");
  await waitFor(() => evaluate(`[...document.querySelectorAll('.crm2-lookup li')].some((li) => li.textContent.trim() === ${js(L.leadNoClientMatch)})`), "no match", 10000);
  await waitFor(() => evaluate(`(() => { const b = [...document.querySelectorAll('.crm2-lead button')].find((x) => x.textContent.trim() === ${js(L.leadCreateClient)}); if (!b) return false; b.click(); return true; })()`), "create client in panel");
  await waitFor(() => evaluate("document.querySelectorAll('.crm2-lead .crm2-panel select option').length >= 2"), "handler options", 10000);
  check("P4 the client form opened in the lead panel, name carried over", "Harness Brand New", await evaluate("document.querySelector('.crm2-lead .crm2-panel input.crm-form-input')?.value ?? null"));
  await setValue(".crm2-lead .crm2-panel select", "3", "change");
  await evaluate("(() => { const c = document.querySelector('.crm2-lead .crm2-panel input[type=checkbox]'); c.click(); return c.checked; })()");
  await wait(700);
  await waitFor(() => clickText(L.create, ".crm2-lead .crm2-panel button"), "Create client");
  await waitFor(() => evaluate("!!document.querySelector('.crm2-lead .crm2-picked')"), "client picked", 10000).catch(() => {});
  check("P4 the new client is picked in the lead", "Harness Brand New", await evaluate("document.querySelector('.crm2-lead .crm2-picked strong')?.textContent.trim() ?? null"));
  await waitFor(() => clickText("Harness Payroll Setup", ".crm2-chip"), "Payroll chip");
  check("P4 Dubai client: the currency is pre-set to AED (Q88)", "AED", await evaluate("document.querySelector('.crm2-sale-row select:nth-of-type(3)')?.value ?? null"));
  await setValue(".crm2-sale-row input", "5000");
  await waitFor(() => clickText(L.leadCreate), "Create lead (2)");
  await waitFor(async () => (await cardsIn("new")).length === 2, "the second card", 10000).catch(() => {});
  check("P4 the card is in New", true, (await cardsIn("new")).includes("Harness Brand New | Harness Payroll Setup"));
  const onDisk = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "crm-records.json"), "utf8"));
  const newOpp = onDisk.find((r) => r.kind === "opportunity" && r.templateId === T.payroll);
  check("P4 on disk: AED, one-time total, stage new", ["AED", "one_time", "total", 5000, "new"], newOpp ? [newOpp.sale.currency, newOpp.sale.type, newOpp.sale.basis, newOpp.sale.amount, newOpp.stage] : null);

  // P5 — totals with no rate.
  check("P5 New total with no rate: EGP and AED separately", `${L_egp} 12,000 + ${L_aed} 5,000${L.totalAedSeparate}`, await columnTotal("new"));

  // P6 — Settings → CRM: the rate.
  // Settings lives in the Administration app (with Org); the app button first, then the page.
  await openApp("Administration");
  await waitFor(() => clickText("Settings", ".nav-apppages button"), "Settings nav").catch(() => {});
  await waitFor(() => evaluate("!!document.querySelector('.crm2-settings [data-section=rate]')"), "Settings CRM section", 15000);
  check("P6 no rate yet", L.settingsRateNone, await evaluate("document.querySelector('.crm2-rate-current')?.textContent.trim()"));
  check("P6 the templates are listed as offered", [L.settingsOffered, L.settingsOffered, L.settingsOffered], await evaluate("[...document.querySelectorAll('.crm2-settings-row .crm2-settings-name span')].map((e) => e.textContent.trim())"));
  await setValue(".crm2-settings [data-section=rate] input", "13.45");
  await setValue(".crm2-settings [data-section=rate] input[type=date]", "2026-09-20");
  await waitFor(() => clickText(L.settingsRateSave), "Save rate");
  await waitFor(async () => (await evaluate("document.querySelector('.crm2-rate-current')?.textContent.trim()")) === L.settingsRateCurrent("13.45", "2026-09-20"), "rate saved", 10000).catch(() => {});
  check("P6 the rate is saved with its date", L.settingsRateCurrent("13.45", "2026-09-20"), await evaluate("document.querySelector('.crm2-rate-current')?.textContent.trim()"));

  // P13 — Settings → "Services & checklists": deleting a template an opportunity links is refused by the
  // server (409 TEMPLATE_IN_USE), and the page SHOWS that refusal. The seeded opportunity #3 links the audit
  // template. The first build swallowed the refusal (verification finding, 22 Sep). The confirm dialog is
  // accepted by overriding window.confirm for this one click.
  const svcRowButton = (name, label) => `(() => { const row = [...document.querySelectorAll('.svc-existing-row')].find((r) => r.querySelector('strong')?.textContent.includes(${js(name)}));
    const b = row && [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === ${js(label)}); if (!b) return false; window.confirm = () => true; b.click(); return true; })()`;
  await waitFor(() => evaluate(svcRowButton("Harness Audit Review", "Delete")), "Delete button on the linked template");
  await waitFor(() => evaluate(`document.body.innerText.includes(${js(VOCAB.CRM_ERRORS.TEMPLATE_IN_USE)})`), "the refusal on screen", 10000).catch(() => {});
  check("P13 a refused template delete shows the server's refusal", true, await evaluate(`document.body.innerText.includes(${js(VOCAB.CRM_ERRORS.TEMPLATE_IN_USE)})`));
  check("P13 ...and the template is still listed", true, await evaluate(`[...document.querySelectorAll('.svc-existing-row strong')].some((s) => s.textContent.includes("Harness Audit Review"))`));

  // P14 — a template created in "Services & checklists" appears in Settings → CRM at once, without a browser
  // reload (listed as not yet offered). The first build loaded that section once per session.
  await setValue('.svc-builder input[placeholder="Service name (e.g. VAT Return)"]', "Harness Brand New Template");
  await setValue('.svc-builder .svc-stage-head input.crm-form-input', "Harness Stage");
  await setValue('.svc-builder .svc-task-row input.crm-form-input', "Harness task");
  // Round 7: the button no longer says "+ CRM tag" (the template save stopped creating a crm.tag).
  await waitFor(() => clickText("Create service", ".svc-builder button"), "Create service");
  await waitFor(() => evaluate(`[...document.querySelectorAll('.crm2-settings-row .crm2-settings-name strong')].some((s) => s.textContent.trim() === "Harness Brand New Template")`), "the new template in Settings → CRM", 15000).catch(() => {});
  check("P14 a new template appears in Settings → CRM without a reload, not yet offered", L.settingsNotOffered,
    await evaluate(`(() => { const r = [...document.querySelectorAll('.crm2-settings-row')].find((x) => x.querySelector('strong')?.textContent.trim() === "Harness Brand New Template"); return r ? r.querySelector('.crm2-settings-name span')?.textContent.trim() : null; })()`));
  await openApp("CRM");
  // The page's own button in the open app's page list. The page and its app are both labelled "CRM", and the app
  // switcher button (which names the open app) comes first in the nav: unscoped, this click opened the app menu
  // instead, and P10's next switch then closed it and never left the page.
  await waitFor(() => clickText(L.navLabel, ".nav-apppages .nav-item"), "back to the new CRM").catch(() => {});
  await waitFor(() => clickText(` ${L.refresh}`.trim(), ".crm2-page button"), "refresh");
  await waitFor(async () => (await columnTotal("new") || "").startsWith(`${L_egp} 79,250`), "converted total", 10000).catch(() => {});
  check("P6 New total converts AED at the rate and names it", `${L_egp} 79,250${L.totalIncludesAed("5,000", "13.45", "2026-09-20")}`, await columnTotal("new"));

  // P7 — filters.
  await waitFor(() => clickText(label("CRM_FAMILIES", "payroll"), ".crm2-pill"), "Payroll pill");
  check("P7 the Payroll pill leaves one card", [[], ["Harness Brand New | Harness Payroll Setup"]], [await cardsIn("assessment"), await cardsIn("new")]);
  check("P7 the column total follows the filter", `${L_egp} 67,250${L.totalIncludesAed("5,000", "13.45", "2026-09-20")}`, await columnTotal("new"));
  await waitFor(() => clickText(L.all, ".crm2-pill"), "All pill");
  await setValue(".crm2-search", "audit");
  check("P7 search by service name", [[], ["Harness Rendered Client | Harness Audit Review"]], [await cardsIn("new"), await cardsIn("assessment")]);
  await setValue(".crm2-search", "");

  // P15 — rounds 2-3: Start work on the seeded Won card. The card stays in Won and is tagged; its Start work
  // button is gone (it shows only while the deal has no engagement).
  const GULF = "Harness Gulf Client"; const GULF_CARD = `${GULF} | Harness VAT Service`;
  const wonCard = `[...document.querySelectorAll(${js(`${column("won")} .crm2-card`)})].find((c) => c.querySelector('.crm2-card-who')?.textContent.includes(${js(GULF)}))`;
  const clickInWonCard = (text) => evaluate(`(() => { const c = ${wonCard}; const b = c && [...c.querySelectorAll('button')].find((x) => x.textContent.trim() === ${js(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
  const wonCardState = () => evaluate(`(() => { const c = ${wonCard}; if (!c) return null;
    return [[...c.querySelectorAll('*')].some((e) => e.tagName !== 'BUTTON' && e.textContent.trim() === ${js(L.workStarted)}), [...c.querySelectorAll('button')].some((b) => b.textContent.trim() === ${js(L.startWork)})]; })()`);
  await waitFor(() => clickInWonCard(L.startWork), "Start work on the Won card");
  await waitFor(async () => (await wonCardState())?.[0] === true, "the Work started tag", 10000).catch(() => {});
  check("P15 Start work: the card stays in Won, shows Work started, and no longer offers Start work", [true, false], await wonCardState());

  // P16 — the Engagements tab lists the unsigned engagement (0 days since work started) and the unsigned
  // exposure is its annual value (1,000 a month). The row is the one holding the client's name: its <tr>, or, in
  // a table built from blocks, the table's direct child that contains the name.
  const engRowShows = (text) => evaluate(`(() => { const t = document.querySelector('.crm2-eng-table'); if (!t) return null;
    const who = [...t.querySelectorAll('*')].find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes(${js(GULF)})));
    if (!who) return null; let row = who.closest('tr'); if (!row) { row = who; while (row.parentElement && row.parentElement !== t) row = row.parentElement; }
    return [...row.querySelectorAll('*')].some((e) => e.textContent.trim() === ${js(text)}) ? ${js(text)} : row.textContent.trim().replace(/\\s+/g, ' ').slice(0, 200); })()`);
  await waitFor(() => clickText(L.tabEngagements, ".crm2-page .insights-tab"), "Engagements tab");
  await waitFor(async () => (await engRowShows(L.stateUnsigned(0))) === L.stateUnsigned(0), "the unsigned engagement row", 15000).catch(() => {});
  check("P16 the Engagements row for the client reads unsigned, 0 days", L.stateUnsigned(0), await engRowShows(L.stateUnsigned(0)));
  check("P16 the unsigned exposure is the annual value", `${L_egp} 12,000`, await evaluate("document.querySelector('.crm2-eng-stat .crm2-money')?.textContent.trim() ?? null"));

  // P17 — the sign button on the Engagements row opens the sign dialog (the one the Won card also opens); confirming
  // turns the chip Active. Back on Pipeline the signed deal has left the board: the board is read once it has
  // reloaded (both New cards are there), so an empty board cannot pass.
  const activeLabel = label("CRM_ENGAGEMENT_STATE_LABELS", "active");
  await waitFor(() => clickText(L.markSigned, ".crm2-eng-table button"), "the sign button on the Engagements row");
  await waitFor(() => evaluate("!!document.querySelector('.crm2-dialog')"), "sign dialog", 10000);
  await waitFor(() => clickText(L.confirmSign, ".crm2-dialog button"), "Confirm signed");
  await waitFor(async () => (await engRowShows(activeLabel)) === activeLabel, "the Active chip", 10000).catch(() => {});
  check("P17 signed from the Engagements row: the chip reads Active", activeLabel, await engRowShows(activeLabel));
  await waitFor(() => clickText(L.tabPipeline, ".crm2-page .insights-tab"), "Pipeline tab");
  await waitFor(async () => (await cardsIn("new")).length === 2 && !(await cardsIn("won")).includes(GULF_CARD), "the board without the signed card", 15000).catch(() => {});
  check("P17 back on Pipeline (reloaded: two cards in New), the signed card has left Won", [2, false], [(await cardsIn("new")).length, (await cardsIn("won")).includes(GULF_CARD)]);

  // P18 — rounds 5-6: the Today tab. Four figure tiles and one row per digest item (the Administrator holds the
  // pipeline too, so the stalled-deals row is shown), every figure the server's.
  await waitFor(() => clickText(L.tabToday, ".crm2-page .insights-tab"), "Today tab");
  await waitFor(() => evaluate(`document.querySelectorAll('.crm2-page .crm2-digest-row').length === ${VOCAB.CRM_TODAY_DIGEST.length}`), "the digest rows", 15000).catch(() => {});
  check("P18 Today: four figure tiles, one row per digest item, no error", [4, VOCAB.CRM_TODAY_DIGEST.length, []],
    [await evaluate("document.querySelectorAll('.crm2-page .crm2-stat').length"), await evaluate("document.querySelectorAll('.crm2-page .crm2-digest-row').length"), await errors()]);

  // P19 — the Renewals tab. The seeded retainer is in the notice window. Its fee is reviewed at 2,400 a month (at or
  // above the default 12% floor over 2,000, so no note is needed), the proposal is recorded, and it is renewed through
  // the renew dialog, which shows the next term's dates as the server sent them (renewal.nextTerm: the month after the
  // last one, twelve months). The row leaves the notice window and the next term is listed under Watching. That next
  // term is then lapsed early from its Watching row, with the reason "fee"; the button is looked up inside that row,
  // because the Lapsed state label has the same text.
  const renewGroup = (group) => `.crm2-page .crm2-renew-group[data-group=${js(group)}] [data-engagement]`;
  const duneRow = (group) => `[...document.querySelectorAll(${js(renewGroup(group))})].find((r) => r.textContent.includes(${js(DUNE)}))`;
  const duneIn = (group) => evaluate(`!!(${duneRow(group)})`);
  const clickInDune = (group, text) => evaluate(`(() => { const r = ${duneRow(group)}; const b = r && [...r.querySelectorAll('button')].find((x) => x.textContent.trim() === ${js(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
  const inDialog = (selector) => evaluate(`!!document.querySelector(${js(`.crm2-page .crm2-dialog ${selector}`)})`);
  await waitFor(() => clickText(L.tabRenewals, ".crm2-page .insights-tab"), "Renewals tab");
  await waitFor(() => duneIn("notice"), "the retainer in the notice window", 15000).catch(() => {});
  check("P19 the retainer is listed in the notice window", true, await duneIn("notice"));
  await waitFor(() => clickInDune("notice", L.reviewFee), "Review fee on the retainer's row");
  await waitFor(() => inDialog(".crm2-renew-amount"), "the review dialog", 10000);
  await setValue(".crm2-page .crm2-dialog .crm2-renew-amount", "2400");
  await waitFor(() => clickText(L.saveReview, ".crm2-page .crm2-dialog button"), "Save review");
  await waitFor(() => clickInDune("notice", L.markProposed), "the proposal button on the retainer's row", 15000);
  await waitFor(() => clickInDune("notice", L.markRenewed), "the renew button on the retainer's row", 15000);
  await waitFor(() => inDialog(".crm2-renew-lede"), "the renew dialog", 10000);
  const duneNext = ymAdd(DUNE_TERM.start, 12);
  check("P19 the renew dialog shows the proposed fee and the next term's dates as the server sent them",
    L.renewLede(`${L_egp} 2,400`, `${duneNext}-01`, monthEnd(ymAdd(duneNext, 11))),
    await evaluate("document.querySelector('.crm2-page .crm2-dialog .crm2-renew-lede')?.textContent.trim() ?? null"));
  await waitFor(() => clickText(L.confirmRenew, ".crm2-page .crm2-dialog button"), "Confirm renewed");
  await waitFor(async () => !(await duneIn("notice")) && (await duneIn("watching")), "the retainer out of the notice window, its next term under Watching", 15000).catch(() => {});
  check("P19 renewed: the retainer left the notice window, and its next term is listed under Watching", [false, true], [await duneIn("notice"), await duneIn("watching")]);
  await waitFor(() => clickInDune("watching", L.markLapsed), "Lapsed on the next term's Watching row");
  await waitFor(() => inDialog(".crm2-lapse-reason"), "the lapse dialog", 10000);
  await setValue(".crm2-page .crm2-dialog .crm2-lapse-reason", "fee", "change");
  await waitFor(() => clickText(L.confirmLapse, ".crm2-page .crm2-dialog button"), "Confirm lapse");
  await waitFor(async () => !(await duneIn("watching")), "the next term out of Watching", 15000).catch(() => {});
  check("P19 lapsed early from its Watching row: it left Watching, and no error is shown", [false, []], [await duneIn("watching"), await errors()]);

  // P20 — the Reports tab: lost and lapsed are two panels, neither inside the other; the Dubai section lists the
  // Dubai client signed in P17 as current and the Dubai client created in P4 (an open deal, no engagement) as
  // prospective. Then back to Pipeline, waiting as P17 does: P8 and P9 read the board, and P10 opens the lead panel,
  // without a tab click.
  await waitFor(() => clickText(L.tabReports, ".crm2-page .insights-tab"), "Reports tab");
  await waitFor(() => evaluate("!!document.querySelector('.crm2-page .crm2-dubai')"), "the reports", 15000).catch(() => {});
  check("P20 lost and lapsed are separate panels", [true, true, false, false], await evaluate(`(() => { const a = document.querySelector('.crm2-page [data-panel=lost]'); const b = document.querySelector('.crm2-page [data-panel=lapsed]');
    return [!!a, !!b, !!(a && b && a.contains(b)), !!(a && b && b.contains(a))]; })()`));
  const dubaiGroup = (group) => evaluate(`[...document.querySelectorAll(${js(`.crm2-page .crm2-dubai [data-group=${js(group)}] .crm2-dubai-name`)})].map((e) => e.textContent.trim())`);
  check("P20 the Dubai section: the signed Dubai client is current, the Dubai prospect is prospective", [[GULF], ["Harness Brand New"]],
    [await dubaiGroup("current"), await dubaiGroup("prospective")]);
  await waitFor(() => clickText(L.tabPipeline, ".crm2-page .insights-tab"), "Pipeline tab (after Reports)");
  await waitFor(async () => (await cardsIn("new")).length === 2, "the board again", 15000).catch(() => {});
  check("P20 back on Pipeline: the board shows its two New cards", 2, (await cardsIn("new")).length);

  // P8 — Won takes the term.
  await evaluate(`(() => { const c = [...document.querySelectorAll('.crm2-card')].find((x) => x.textContent.includes('Harness VAT Service')); const s = c.querySelector('select.crm2-move');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'won'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(() => evaluate("!!document.querySelector('.crm2-dialog input[type=month]')"), "Won dialog", 10000);
  await setValue(".crm2-dialog input[type=month]", "2026-10");
  await setValue(".crm2-dialog input[inputmode=numeric]", "12");
  await waitFor(() => clickText(L.confirmWon), "Mark won");
  await waitFor(async () => (await cardsIn("won")).length === 1, "the card in Won", 10000).catch(() => {});
  check("P8 the card is in Won", ["Harness Rendered Client | Harness VAT Service"], await cardsIn("won"));
  check("P8 it shows the term", L.termRecurring("2026-10", 12), await evaluate(`document.querySelector(${js(`${column("won")} .crm2-card-term`)})?.textContent.trim() ?? null`));

  // P9 — Lost with Other needs a note; Show lost; Reopen.
  await evaluate(`(() => { const c = [...document.querySelectorAll('.crm2-card')].find((x) => x.textContent.includes('Harness Payroll Setup')); [...c.querySelectorAll('button')].find((b) => b.textContent.trim() === ${js(L.markLost)}).click(); return true; })()`);
  await waitFor(() => evaluate("!!document.querySelector('.crm2-dialog select')"), "Lost dialog", 10000);
  await setValue(".crm2-dialog select", "other", "change");
  await waitFor(() => clickText(L.confirmLost), "Mark lost (no note)");
  await waitFor(async () => (await evaluate("document.querySelector('.crm2-dialog .crm2-error')?.textContent.trim() ?? null")) !== null, "refusal", 10000).catch(() => {});
  check("P9 Other with no note is refused with the server's message", VOCAB.CRM_ERRORS.NOTE_REQUIRED, await evaluate("document.querySelector('.crm2-dialog .crm2-error')?.textContent.trim() ?? null"));
  await setValue(".crm2-dialog input.crm-form-input", "Budget moved to next year");
  await waitFor(() => clickText(L.confirmLost), "Mark lost (with note)");
  await waitFor(async () => !(await cardsIn("new")).includes("Harness Brand New | Harness Payroll Setup"), "card left the board", 10000).catch(() => {});
  check("P9 the lost card left the board", false, (await cardsIn("new")).includes("Harness Brand New | Harness Payroll Setup"));
  await evaluate(`(() => { const l = [...document.querySelectorAll('.crm2-inline-check')].find((x) => x.textContent.trim() === ${js(L.showLost)}); l.querySelector('input').click(); return true; })()`);
  await waitFor(() => evaluate("document.querySelectorAll('.crm2-lost-row').length === 1"), "lost list", 10000).catch(() => {});
  check("P9 Show lost lists it with its reason and note", `${label("CRM_LOST_REASONS", "other")}: Budget moved to next year`,
    await evaluate("document.querySelector('.crm2-lost-row span:nth-child(2)')?.textContent.trim() ?? null"));
  await evaluate(`(() => { [...document.querySelectorAll('.crm2-lost-row button')][0].click(); return true; })()`);
  await waitFor(() => evaluate("!!document.querySelector('.crm2-dialog input.crm-form-input')"), "Reopen dialog", 10000);
  await typeInto(".crm2-dialog input.crm-form-input", "They asked again");
  await waitFor(() => clickText(L.confirmReopen, ".crm2-dialog button"), "Reopen");
  await waitFor(async () => (await cardsIn("new")).includes("Harness Brand New | Harness Payroll Setup"), "card back", 10000).catch(() => {});
  check("P9 reopened at its last stage (New)", true, (await cardsIn("new")).includes("Harness Brand New | Harness Payroll Setup"));
  check("P9 no error banner", [], await errors());

  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(SHOT, Buffer.from(shot.data, "base64"));
  console.log(`  screenshot: ${SHOT}`);

  // P10 — lifetime. Round 7 retired the old CRM screen this row used to leave to, so it leaves through the app
  // switcher to another app (Administration, then Settings), which unmounts the view, and comes back through the
  // CRM app. The leave is asserted by the view being gone from the DOM, not only by a title.
  await waitFor(() => clickText(L.newLead), "New lead button (3)");
  await waitFor(() => evaluate("!!document.querySelector('.crm2-lead input.crm-form-input')"), "lead panel (3)");
  await typeInto(".crm2-lead input.crm-form-input", "Harness Half Typed Lead");
  await openApp("Administration").catch(() => {});
  await waitFor(() => clickText("Settings", ".nav-apppages button"), "leave to Settings").catch(() => {});
  await waitFor(async () => (await h1()) === "Settings", "left the new CRM", 10000).catch(() => {});
  const leftTo = [await h1(), await evaluate("!!document.querySelector('.crm2-page')")];
  await openApp("CRM").catch(() => {});
  await waitFor(async () => (await h1()) === L.title, "back on the new CRM", 10000).catch(() => {});
  check("P10 left the page (the view unmounted), then came back", [["Settings", false], L.title], [leftTo, await h1()]);
  check("P10 the half-typed lead survived", "Harness Half Typed Lead", await evaluate("document.querySelector('.crm2-lead input.crm-form-input')?.value ?? null"));

  // P12 — phone width (390 px): the CRM page does not overflow its container. The board scrolls sideways
  // INSIDE its own box by design (one column per 78% of the screen), so it is measured separately.
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await wait(800);
  const phone = await evaluate(`(() => { const p = document.querySelector('.crm2-page'); const b = document.querySelector('.crm2-board');
    return { page: p ? p.scrollWidth <= p.clientWidth + 1 : null, boardScrolls: b ? getComputedStyle(b).overflowX : null }; })()`);
  check("P12 phone width: the CRM page does not overflow its container", true, phone.page);
  check("P12 phone width: the board scrolls inside its own box", "auto", phone.boardScrolls);
  if (process.env.CRM_SHOT) {
    const mobileShot = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(SHOT.replace(/\.png$/, "-phone.png"), Buffer.from(mobileShot.data, "base64"));
  }
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });

  // P21, P22 — ticket 1894 (round 8), Settings → CRM "Services in the CRM", on the template P14 created (no CRM fields
  // stored). The section's reloads are held IN THE BROWSER after the server answered them (CDP Fetch, response stage),
  // so a held answer is what was stored before; each is delivered only when the row says so. Leaving Settings for
  // another Administration page and coming back reloads the section; in development React runs a mount effect twice
  // (StrictMode), so a return starts one or two loads, and every one of them is held.
  const SERVICES_ANSWER = [{ urlPattern: "*/integrations/crm/services", requestStage: "Response" }];
  const NEW_TPL = "Harness Brand New Template"; const LATE_TPL = "Harness Late Load Template";
  const settingsRow = (name) => `[...document.querySelectorAll('.crm2-settings-row')].find((x) => x.querySelector('strong')?.textContent.trim() === ${js(name)})`;
  const rowShows = (name) => evaluate(`(() => { const r = ${settingsRow(name)}; const s = r ? r.querySelectorAll('select') : []; return s.length >= 2 ? [s[0].value, s[1].value] : null; })()`);
  const rowSaved = (name) => evaluate(`(() => { const r = ${settingsRow(name)}; const b = r && r.querySelector('button'); return !!b && b.disabled; })()`);
  const pickIn = (name, index, value) => evaluate(`(() => { const r = ${settingsRow(name)}; const el = r && r.querySelectorAll('select')[${index}]; if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${js(value)}); el.dispatchEvent(new Event("change", { bubbles: true })); return el.value; })()`);
  const saveRow = (name) => evaluate(`(() => { const r = ${settingsRow(name)}; const b = r && r.querySelector('button'); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const storedCrm = (name) => { const t = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "service-templates.json"), "utf8")).find((x) => x.name === name);
    return t ? (t.crm ? [t.crm.family ?? null, t.crm.suggestedType ?? null] : "no crm key") : "absent"; };
  const pausedSince = (mark) => cdp.events.slice(mark).filter((e) => e.method === "Fetch.requestPaused");
  // Every services answer held since `mark`: waits for the first, then a moment for a second from the same trigger.
  const heldSince = async (mark, what) => { await waitFor(() => pausedSince(mark).length > 0, what, 15000); await wait(1000); return pausedSince(mark); };
  const heldServices = async (paused) => { const b = await cdp.send("Fetch.getResponseBody", { requestId: paused.params.requestId });
    return JSON.parse(b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body).services || []; };
  // Deliver held answers in the order they were asked, each followed by a second for the page to apply it.
  const deliver = async (list) => {
    for (const paused of list) {
      const mark = cdp.events.length;
      await cdp.send("Fetch.continueRequest", { requestId: paused.params.requestId });
      await waitFor(() => cdp.events.slice(mark).some((e) => /^Network\.loading(Finished|Failed)$/.test(e.method) && e.params.requestId === paused.params.networkId), "a held answer delivered", 10000).catch(() => {});
      await wait(1000);
    }
  };
  const leaveAndReturn = async () => {
    await waitFor(() => evaluate(`(() => { const b = [...document.querySelectorAll('.nav-apppages button')].find((x) => x.textContent.trim() !== "Settings"); if (!b) return false; b.click(); return true; })()`), "another Administration page");
    await waitFor(() => evaluate("!document.querySelector('.crm2-settings')"), "Settings left", 10000);
    await waitFor(() => clickText("Settings", ".nav-apppages button"), "back to Settings");
  };
  await openApp("Administration");
  await waitFor(() => clickText("Settings", ".nav-apppages button"), "Settings nav (P21)");
  await waitFor(() => evaluate(`!!(${settingsRow(NEW_TPL)})`), "the P14 template in Settings → CRM", 15000);
  await wait(1500); // this visit's loads settle

  // P21 — a save made while the reloads are held; the held (older) answers are then delivered; then ONE field is
  // changed and saved. The file must keep both fields, and the row must show them. On the base (5cff74e) a late answer
  // put the old empty values back, clean, as if stored, and the one-field save sent the family as "not set", clearing it.
  let mark = cdp.events.length;
  await cdp.send("Fetch.enable", { patterns: SERVICES_ANSWER });
  await leaveAndReturn();
  const held21 = await heldSince(mark, "the held services answer");
  await waitFor(() => evaluate(`!!(${settingsRow(NEW_TPL)})`), "the rows on screen while the reload is held");
  const held21Fields = [];
  for (const paused of held21) { const t = (await heldServices(paused)).find((s) => s.name === NEW_TPL); held21Fields.push(t ? [t.family ?? null, t.suggestedType ?? null] : "absent"); }
  check("P21 precondition: every held answer is what was stored before the save (the template has no CRM fields in it)", true,
    held21Fields.length > 0 && held21Fields.every((f) => JSON.stringify(f) === JSON.stringify([null, null])));
  await pickIn(NEW_TPL, 0, "payroll"); await pickIn(NEW_TPL, 1, "one_time");
  await waitFor(() => saveRow(NEW_TPL), "Save on the template's row");
  await waitFor(async () => JSON.stringify(storedCrm(NEW_TPL)) === JSON.stringify(["payroll", "one_time"]) && (await rowSaved(NEW_TPL)), "the save answered", 10000).catch(() => {});
  check("P21 both fields saved while the reload is held: the file stores both", ["payroll", "one_time"], storedCrm(NEW_TPL));
  await deliver(held21);
  await cdp.send("Fetch.disable");
  check("P21 the held (older) answers delivered: the row still shows what is stored", ["payroll", "one_time"], await rowShows(NEW_TPL));
  await pickIn(NEW_TPL, 1, "recurring");
  await waitFor(() => saveRow(NEW_TPL), "Save (the suggested type only)");
  await waitFor(async () => JSON.stringify(storedCrm(NEW_TPL)) !== JSON.stringify(["payroll", "one_time"]) && (await rowSaved(NEW_TPL)), "the second save answered", 10000).catch(() => {});
  check("P21 then only the suggested type changed and saved: the file keeps BOTH fields, and the row shows them",
    [["payroll", "recurring"], ["payroll", "recurring"]], [storedCrm(NEW_TPL), await rowShows(NEW_TPL)]);

  // P22 — a reload started while older ones are still out wins. The older answers are held; a template is created in
  // "Services & checklists" (the list changes, so the section loads again, and that newer answer is let through); the
  // older answers are delivered last. The new template must stay listed, and P21's row keep its stored fields. On the
  // base no newer load started while one was out, and the older answers, delivered, did not list the new template.
  mark = cdp.events.length;
  await cdp.send("Fetch.enable", { patterns: SERVICES_ANSWER });
  await leaveAndReturn();
  const held22 = await heldSince(mark, "the older services answers, held");
  const markCreate = cdp.events.length;
  await setValue('.svc-builder input[placeholder="Service name (e.g. VAT Return)"]', LATE_TPL);
  await setValue('.svc-builder .svc-stage-head input.crm-form-input', "Harness Stage");
  await setValue('.svc-builder .svc-task-row input.crm-form-input', "Harness task");
  await waitFor(() => clickText("Create service", ".svc-builder button"), "Create service (P22)");
  const newer22 = await heldSince(markCreate, "a newer services load").catch(() => []);
  await deliver(newer22);
  const listedBefore = await evaluate(`!!(${settingsRow(LATE_TPL)})`);
  let olderLists = false;
  for (const paused of held22) if ((await heldServices(paused)).some((s) => s.name === LATE_TPL)) olderLists = true;
  check("P22 precondition: the older answers were read before the template existed; a newer load started and, answered, lists it",
    [false, true, true], [olderLists, newer22.length > 0, listedBefore]);
  await deliver(held22);
  await cdp.send("Fetch.disable");
  check("P22 the older answers delivered last: the new template is still listed, and P21's row still shows its stored fields",
    [true, ["payroll", "recurring"]], [await evaluate(`!!(${settingsRow(LATE_TPL)})`), await rowShows(NEW_TPL)]);

  // P23 — ticket 1898. The rate's PUT is answered 500 with no body (so no refusal text): the error shown is the save's.
  const rateCurrent = () => evaluate("document.querySelector('.crm2-rate-current')?.textContent.trim()");
  const settingsError = () => evaluate("document.querySelector('.crm2-settings > .crm2-error')?.textContent.trim() ?? null");
  const RATE_PUT = [{ urlPattern: "*/integrations/crm/exchange-rate", requestStage: "Request" }];
  mark = cdp.events.length;
  await cdp.send("Fetch.enable", { patterns: RATE_PUT });
  await setValue('.crm2-settings-block[data-section="rate"] input[inputmode="decimal"]', "13.6");
  await waitFor(() => clickText(L.settingsRateSave), "Save rate (P23)");
  const put23 = await waitFor(() => pausedSince(mark).find((e) => e.params.request.method === "PUT"), "the rate PUT held", 10000);
  await cdp.send("Fetch.fulfillRequest", { requestId: put23.params.requestId, responseCode: 500, responseHeaders: [{ name: "Content-Type", value: "text/plain" }], body: "" });
  await cdp.send("Fetch.disable");
  await waitFor(() => settingsError(), "the save error", 10000).catch(() => {});
  check("P23 a failed rate save (500, no refusal text) shows the save's own error", L.saveFailed, await settingsError());

  // P24 — ticket 1897. The rate and renewal reloads are held (leave Settings and come back); both are saved while they
  // are out; the held answers, read before the saves, are delivered last. On the base the older rate and renewal
  // version came back on screen and the next save was refused as a version conflict.
  const RELOADS = [{ urlPattern: "*/integrations/crm/exchange-rate", requestStage: "Response" }, { urlPattern: "*/integrations/crm/renewal-settings", requestStage: "Response" }];
  const RENEWAL_INPUT = '.crm2-renewal-row[data-field="feeFloorPercent"] input';
  const renewalShown = () => evaluate(`document.querySelector(${js(RENEWAL_INPUT)})?.value ?? null`);
  const renewalStored = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "crm-renewal-settings.json"), "utf8")); } catch { return null; } };
  // Held writes are let straight through: only the reloads (GET) are held.
  const passWrites = async (from) => { for (const e of pausedSince(from)) if (e.params.request.method !== "GET" && !e.passed) { e.passed = true; await cdp.send("Fetch.continueRequest", { requestId: e.params.requestId }); } };
  const floorBefore = await renewalShown();
  const floorNew = String((Number(floorBefore) || 0) + 3);
  mark = cdp.events.length;
  await cdp.send("Fetch.enable", { patterns: RELOADS });
  await leaveAndReturn();
  await waitFor(() => { const held = pausedSince(mark).filter((e) => e.params.request.method === "GET");
    return held.some((e) => /exchange-rate/.test(e.params.request.url)) && held.some((e) => /renewal-settings/.test(e.params.request.url)); }, "both reloads held", 15000);
  await wait(1000);
  const held24 = pausedSince(mark).filter((e) => e.params.request.method === "GET");
  await setValue('.crm2-settings-block[data-section="rate"] input[inputmode="decimal"]', "13.7");
  await waitFor(() => clickText(L.settingsRateSave), "Save rate (P24)");
  await waitFor(async () => { await passWrites(mark); return (await rateCurrent()) === L.settingsRateCurrent("13.7", "2026-09-20") || (await rateCurrent())?.includes("13.7"); }, "the rate saved", 10000).catch(() => {});
  const rateSaved24 = await rateCurrent();
  await setValue(RENEWAL_INPUT, floorNew);
  await waitFor(() => clickText(L.settingsRenewalSave), "Save renewal settings (P24)");
  await waitFor(async () => { await passWrites(mark); return evaluate("!!document.querySelector('.crm2-renewal-settings .crm2-notice')"); }, "the renewal settings saved", 10000).catch(() => {});
  check("P24 precondition: both saves landed while the reloads were held (the rate names 13.7; the file stores the new floor)",
    [true, Number(floorNew)], [String(rateSaved24 || "").includes("13.7"), renewalStored()?.feeFloorPercent ?? renewalStored()?.values?.feeFloorPercent ?? null]);
  await deliver(held24);
  await cdp.send("Fetch.disable");
  check("P24 the held (older) answers delivered: the saved rate and renewal floor stay on screen",
    [rateSaved24, floorNew], [await rateCurrent(), await renewalShown()]);
  await setValue('.crm2-settings-block[data-section="rate"] input[inputmode="decimal"]', "13.8");
  await waitFor(() => clickText(L.settingsRateSave), "Save rate again (P24)");
  await waitFor(async () => String((await rateCurrent()) || "").includes("13.8") || (await settingsError()), "the next rate save answered", 10000).catch(() => {});
  check("P24 the next rate save goes through (no version conflict)", [true, null], [String((await rateCurrent()) || "").includes("13.8"), await settingsError()]);

  // P25 — ticket 1908. The CRM app: the switcher names it; its one page is not listed again under it.
  await openApp("CRM");
  await waitFor(async () => (await evaluate("document.querySelector('.topbar h1')?.textContent.trim()")) === L.title, "the CRM page (P25)", 15000).catch(() => {});
  check("P25 CRM is named once: the switcher says CRM, and no page button repeats it",
    ["CRM", 0], [await evaluate("document.querySelector('.nav-appswitch-btn span')?.textContent.trim()"),
      await evaluate("[...document.querySelectorAll('.nav-apppages button')].filter((b) => b.textContent.trim() === 'CRM').length")]);

  // P11 — the page raised nothing.
  const exceptions = cdp.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text);
  const consoleErrors = cdp.events.filter((e) => e.method === "Runtime.consoleAPICalled" && e.params?.type === "error").map((e) => (e.params.args || []).map((a) => a.value ?? a.description).join(" "));
  check("P11 no uncaught exception", [], exceptions);
  check("P11 no console error", [], consoleErrors.filter((m) => !/Failed to load resource|favicon/i.test(String(m))));
} catch (error) {
  console.error("COULD NOT LOOK:", error?.stack || error); process.exitCode = 2;
  // What the page showed when the run stopped: the title, the nav, and the start of the body.
  try {
    const r = await cdp?.send("Runtime.evaluate", { returnByValue: true, expression: `JSON.stringify({ h1: document.querySelector('.topbar h1')?.textContent.trim(),
      nav: [...document.querySelectorAll('nav button')].map((b) => b.textContent.trim()).filter(Boolean).slice(0, 30),
      body: document.body ? document.body.innerText.slice(0, 600) : null })` });
    console.error("  page:", r?.result?.value);
  } catch {}
} finally {
  try { cdp?.ws?.close(); } catch {}
  try { await vite?.close(); } catch {}
  for (const child of [browser, server]) if (child && !child.killed) { child.kill("SIGTERM"); await Promise.race([once(child, "exit"), wait(1500)]).catch(() => {}); }
  try { mock.close(); } catch {}
  if (!process.env.CRM_SHOT) { try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch {} }
  else { try { fs.rmSync(path.join(SCRATCH, "chrome"), { recursive: true, force: true }); } catch {} }
}
const failed = results.filter((r) => !r.ok).length;
console.log(`CRM r1b rendered: ${results.length - failed}/${results.length} passed`);
if (process.exitCode !== 2) process.exitCode = failed ? 1 : 0;
