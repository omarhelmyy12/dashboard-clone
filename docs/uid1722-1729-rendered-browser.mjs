// Rendered browser evidence for Administration, dashboard, Closings, branding and org scope.
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { CAPABILITY_KEYS } from "../shared/company-role-model.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const profile = fs.mkdtempSync(path.join(os.tmpdir(), "uid1722-browser-"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => { const server = net.createServer(); server.once("error", reject); server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); }); });
const waitFor = async (predicate, label, timeout = 15000) => { const until = Date.now() + timeout; let last; while (Date.now() < until) { try { last = await predicate(); if (last) return last; } catch (error) { last = error.message; } await wait(50); } throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`); };
class Cdp { constructor(ws) { this.ws = ws; this.seq = 0; this.pending = new Map(); ws.addEventListener("message", (event) => { const msg = JSON.parse(event.data); if (!msg.id || !this.pending.has(msg.id)) return; const pending = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? pending.reject(new Error(msg.error.message)) : pending.resolve(msg.result || {}); }); } send(method, params = {}) { const id = ++this.seq; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); } }
let vite; let browser; let cdp; let output = ""; const results = [];
const check = (label, expected, actual) => { assert.deepEqual(actual, expected, label); results.push(label); console.log(`PASS ${label}: ${JSON.stringify(actual)}`); };
try {
  const appPort = await freePort(); const debugPort = await freePort(); const pageUrl = `http://127.0.0.1:${appPort}/docs/uid1722-1729-rendered-harness.html`;
  vite = spawn(process.execPath, [path.join(APP, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(appPort), "--strictPort"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"] });
  vite.stdout.on("data", (chunk) => { output += chunk; }); vite.stderr.on("data", (chunk) => { output += chunk; });
  await waitFor(async () => { try { return (await fetch(pageUrl)).ok; } catch { return false; } }, "Vite renderer");
  const chrome = [process.env.CHROME_BIN, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].filter(Boolean).find(fs.existsSync);
  assert.ok(chrome, "Chrome or Edge is required");
  browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-sync", "--disable-extensions", "--no-first-run", "--remote-allow-origins=*", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, pageUrl], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  browser.stderr.on("data", (chunk) => { output += chunk; });
  const targets = await waitFor(async () => { try { const rows = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); return rows.find((row) => row.type === "page" && row.webSocketDebuggerUrl) ? rows : null; } catch { return null; } }, "browser target");
  const target = targets.find((row) => row.type === "page" && row.webSocketDebuggerUrl); const ws = new WebSocket(target.webSocketDebuggerUrl); await once(ws, "open"); cdp = new Cdp(ws); await cdp.send("Runtime.enable");
  const evaluate = async (expression) => { const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result?.value; };
  // Round 7: the load anchor was the old CRM fixture (retired); the closings sign-off form now marks the render.
  await waitFor(() => evaluate("!!document.querySelector('[data-closing=assigned] [data-testid=closing-signoff-form]')"), "all rendered feature fixtures");
  const errors = await evaluate("[...document.querySelectorAll('vite-error-overlay')].map(x=>x.textContent)"); check("render has no Vite error overlay", [], errors);
  check("Administration renders every atomic capability exactly once", CAPABILITY_KEYS.length, await evaluate("document.querySelectorAll('[data-admin-editor=true] [data-testid=account-capability-overrides] .capability-row').length"));
  check("Administration exposes immutable security rank", true, await evaluate("!!document.querySelector('[data-admin-editor=true] [data-security-rank-immutable=true]')"));
  check("Administration exposes exactly one company selector", 1, await evaluate("[...document.querySelectorAll('[data-admin-editor=true] label')].filter(x=>x.textContent.includes('Company membership')).length"));
  check("basic dashboard renders the four approved cards", ["Active Tasks", "Pending Confirmation", "Overdue Tasks", "Completed Tasks"], await evaluate("[...document.querySelectorAll('[data-dashboard=basic] .hl-kpi-label')].map(x=>x.textContent)"));
  check("pending confirmation counts only the signed-in submitter", "1", await evaluate("[...document.querySelectorAll('[data-dashboard=basic] .hl-kpi')].find(x=>x.textContent.includes('Pending Confirmation'))?.querySelector('.hl-kpi-val')?.textContent"));
  check("senior dashboard adds unassigned metric", true, await evaluate("[...document.querySelectorAll('[data-dashboard=senior] .hl-kpi-label')].some(x=>x.textContent==='Unassigned')"));
  check("financial capability renders executive panels", true, await evaluate("!!document.querySelector('[data-dashboard=financial] .role-dashboard')"));
  // Round 7: the four old-CRM rows (PM and handler pickers, the Won lifecycle choices, the Won card) went with CrmView.
  check("assigned closing manager sees three-answer sign-off form", [true, 3], [await evaluate("!!document.querySelector('[data-closing=assigned] [data-testid=closing-signoff-form]')"), await evaluate("document.querySelectorAll('[data-closing=assigned] [data-testid=closing-signoff-form] textarea').length")]);
  // Ticket 1866: the assigned Project Manager SUBMITS the form. Exactly one POST, carrying the engagement's ids and the
  // month; the page does not reload (a marker set before the click survives); the signed block appears. Before the
  // fix the handler called preventDefault on the engagement row, threw, and the browser submitted the form natively.
  await evaluate(`(() => { window.__closingMarker = "still-here"; window.__closingPosts = []; const real = window.fetch.bind(window);
    window.fetch = (url, opts = {}) => { if (String(opts.method || "GET").toUpperCase() === "POST" && String(url).includes("/closing-signoffs")) {
      window.__closingPosts.push(JSON.parse(opts.body || "{}"));
      return Promise.resolve(new Response(JSON.stringify({ source: "server", closing: { id: 77, projectId: 900, period: "2026-09", signedAt: "2026-10-03T10:00:00.000Z" } }), { status: 201, headers: { "content-type": "application/json" } })); }
      return real(url, opts); };
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    [...document.querySelectorAll("[data-closing=assigned] [data-testid=closing-signoff-form] textarea")].forEach((el, i) => { set.call(el, "Answer " + (i + 1)); el.dispatchEvent(new Event("input", { bubbles: true })); });
    return true; })()`);
  await wait(150);
  await evaluate(`(document.querySelector("[data-closing=assigned] [data-testid=closing-signoff-form] button[type=submit]").click(), true)`);
  await waitFor(() => evaluate("!!document.querySelector('[data-closing=assigned] [data-testid=closing-signed]') || window.__closingMarker !== 'still-here'"), "the sign-off outcome", 5000).catch(() => null);
  await wait(300);
  check("assigned closing manager submits the form: one POST, no reload, the signed block", [[{ companyId: 101, clientId: 501, projectId: 900, milestoneId: 1900, period: "2026-09", answers: ["Answer 1", "Answer 2", "Answer 3"] }], "still-here", true],
    [await evaluate("window.__closingPosts ?? null"), await evaluate("window.__closingMarker ?? null"), await evaluate("!!document.querySelector('[data-closing=assigned] [data-testid=closing-signed]')")]);
  check("unassigned closing manager sees refusal guidance instead of form", [false, true], [await evaluate("!!document.querySelector('[data-closing=unassigned] [data-testid=closing-signoff-form]')"), await evaluate("!!document.querySelector('[data-closing=unassigned] [data-testid=closing-not-assigned]')")]);
  check("Benchmark wordmark replaces Kozman branding", [true, false], [await evaluate("document.querySelector('[data-brand=benchmark]').textContent.includes('Benchmark')"), await evaluate("document.querySelector('[data-brand=benchmark]').textContent.includes('Kozman')")]);
  check("Kozman org chart contains only its roster account", [true, false], [await evaluate("document.querySelector('[data-org-company=kozman] .org-companies').textContent.includes('Kozman Roster Person')"), await evaluate("document.querySelector('[data-org-company=kozman] .org-companies').textContent.includes('Benchmark Roster Person')")]);
  check("Benchmark org hides other-company, unlisted, admin and inactive rows", [true, false, false, false, false], [
    await evaluate("document.querySelector('[data-org-company=benchmark] .org-companies').textContent.includes('Benchmark Roster Person')"), await evaluate("document.querySelector('[data-org-company=benchmark] .org-companies').textContent.includes('Kozman Roster Person')"),
    await evaluate("document.querySelector('[data-org-company=benchmark] .org-companies').textContent.includes('Unlisted Person')"), await evaluate("document.querySelector('[data-org-company=benchmark] .org-companies').textContent.includes('System Administrator')"), await evaluate("document.querySelector('[data-org-company=benchmark] .org-companies').textContent.includes('Inactive Person')"),
  ]);
  console.log(`UID 1722-1729 rendered browser matrix: ${results.length}/${results.length} passed`);
} finally {
  try { cdp?.ws?.close(); } catch {}
  for (const child of [browser, vite]) if (child && !child.killed) { child.kill("SIGTERM"); await Promise.race([once(child, "exit"), wait(1500)]).catch(() => {}); }
  fs.rmSync(profile, { recursive: true, force: true });
}
