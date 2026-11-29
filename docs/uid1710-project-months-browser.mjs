// UID 1710 rendered browser matrix. Uses Vite + real React DOM rendering and a disposable local fixture API.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "uid1710-browser-"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const port = probe.address().port; probe.close(() => resolve(port)); });
});
const waitFor = async (predicate, label, timeout = 15000) => {
  const end = Date.now() + timeout; let last;
  while (Date.now() < end) { try { last = await predicate(); if (last) return last; } catch (error) { last = error.message; } await wait(50); }
  throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`);
};
let pass = 0;
const check = (label, expected, actual) => { assert.deepEqual(actual, expected, label); pass += 1; console.log(`PASS ${label}: ${JSON.stringify(actual)}`); };

const alpha = {
  milestones: [
    { id: 1, projectId: 900, name: "Jul 2026 — Monthly Closing", sequence: 0 },
    { id: 2, projectId: 900, name: "Aug 2026 — Monthly Closing", sequence: 10 },
    { id: 3, projectId: 900, name: "Sep 2026 — Monthly Closing", sequence: 20 },
    { id: 44, projectId: 901, name: "Foreign milestone", sequence: 0 },
  ],
  tasks: [
    { id: 11, name: "July done", milestoneId: 1, milestone: "Jul 2026 — Monthly Closing", status: "completed" },
    { id: 12, name: "August open", milestoneId: 2, milestone: "Aug 2026 — Monthly Closing", status: "open" },
  ],
};
const stale = { milestones: [{ id: 9, projectId: 900, name: "Oct 2026 — Monthly Closing", sequence: 30 }], tasks: [] };
let fixtureRequests = 0;
const fixtureApi = http.createServer(async (req, res) => {
  fixtureRequests += 1;
  const scope = new URL(req.url, "http://fixture.invalid").searchParams.get("scope");
  if (scope === "stale") await wait(500);
  const body = scope === "alpha" ? alpha : scope === "stale" ? stale : { milestones: [], tasks: [] };
  res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
});

class Cdp {
  constructor(ws) { this.ws = ws; this.seq = 0; this.pending = new Map(); ws.addEventListener("message", (event) => { const msg = JSON.parse(event.data); if (!msg.id) return; const pending = this.pending.get(msg.id); if (!pending) return; this.pending.delete(msg.id); msg.error ? pending.reject(new Error(msg.error.message)) : pending.resolve(msg.result || {}); }); }
  send(method, params = {}) { const id = ++this.seq; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
}

let vite; let browser; let cdp; let output = "";
try {
  await new Promise((resolve, reject) => { fixtureApi.once("error", reject); fixtureApi.listen(0, "127.0.0.1", resolve); });
  const appPort = await freePort(); const debugPort = await freePort();
  const fixtureUrl = `http://127.0.0.1:${fixtureApi.address().port}/fixture`;
  const pageUrl = `http://127.0.0.1:${appPort}/docs/uid1710-project-months-harness.html?fixture=${encodeURIComponent(fixtureUrl)}`;
  vite = spawn(process.execPath, [path.join(APP, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(appPort), "--strictPort"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"] });
  vite.stdout.on("data", (chunk) => { output += chunk; }); vite.stderr.on("data", (chunk) => { output += chunk; });
  await waitFor(async () => { try { return (await fetch(pageUrl)).ok; } catch { return false; } }, "Vite renderer");
  const chrome = [process.env.CHROME_BIN, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean).find(fs.existsSync);
  assert.ok(chrome, "Chrome or Edge is required");
  browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-sync", "--disable-extensions", "--no-first-run", "--remote-allow-origins=*", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, pageUrl], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  browser.stderr.on("data", (chunk) => { output += chunk; });
  const targets = await waitFor(async () => { try { const rows = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); return rows.find((row) => row.type === "page" && row.webSocketDebuggerUrl) ? rows : null; } catch { return null; } }, "browser target");
  const target = targets.find((row) => row.type === "page" && row.webSocketDebuggerUrl);
  const ws = new WebSocket(target.webSocketDebuggerUrl); await once(ws, "open"); cdp = new Cdp(ws);
  await cdp.send("Runtime.enable"); await cdp.send("Page.enable");
  const evaluate = async (expression) => { const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result?.value; };
  const loaded = () => evaluate("document.querySelector('[data-loading]')?.dataset.loading === 'false'");
  await waitFor(loaded, "initial fixture render");
  const monthState = () => evaluate(`([...document.querySelectorAll('#root details.acc-month')].map((row) => ({ name: row.dataset.monthName, count: Number(row.dataset.taskCount), text: row.textContent })))`);
  let months = await monthState();
  check("milestones are rendered first, including empty September", ["Jul 2026 — Monthly Closing", "Aug 2026 — Monthly Closing", "Sep 2026 — Monthly Closing"], months.map((row) => row.name));
  check("populated milestones retain their matching tasks", [1, 1, 0], months.map((row) => row.count));
  check("empty milestone displays the missing-generation state", true, months[2].text.includes("0 tasks") && months[2].text.includes("Task generation missing"));
  check("foreign-project milestones stay outside the project scope", false, months.some((row) => row.name === "Foreign milestone"));

  const requestsBeforeReload = fixtureRequests;
  await cdp.send("Page.reload", { ignoreCache: true });
  await waitFor(async () => fixtureRequests > requestsBeforeReload && await loaded(), "reload fixture render");
  check("reload preserves empty September", true, (await monthState()).some((row) => row.name.startsWith("Sep 2026") && row.count === 0));

  await evaluate("document.querySelector('[data-scope=empty]').click()"); await waitFor(loaded, "genuine empty scope");
  check("genuine empty scope shows no fabricated month", { months: 0, empty: true }, { months: (await monthState()).length, empty: await evaluate("!!document.querySelector('[data-genuine-empty=true]')") });

  await evaluate("document.querySelector('[data-scope=stale]').click(); document.querySelector('[data-scope=alpha]').click()");
  await waitFor(loaded, "rapid switch current response"); await wait(650);
  months = await monthState();
  check("late stale response cannot populate the active scope", { scope: "alpha", hasSeptember: true, hasOctober: false }, {
    scope: await evaluate("document.querySelector('[data-active-scope]')?.dataset.activeScope"),
    hasSeptember: months.some((row) => row.name.startsWith("Sep 2026")), hasOctober: months.some((row) => row.name.startsWith("Oct 2026")),
  });
  check("rendered test exercised real fixture network requests", true, fixtureRequests >= 5);
  await waitFor(() => evaluate("!!document.querySelector('[data-real-projects-view=true] details.acc-month')"), "real ProjectsView render");
  const collisionTasks = () => evaluate(`([...document.querySelectorAll('[data-real-projects-view=true] .acc-task-title')].map((row) => row.textContent.trim()))`);
  check("real ProjectsView isolates project 900 despite an identical project name", ["Project 900 task", "Unique legacy milestone task"], await collisionTasks());
  check("ambiguous legacy milestone-name task is absent from the rendered DOM", false, (await evaluate("document.querySelector('[data-real-projects-view=true]').textContent")).includes("Ambiguous legacy milestone task"));
  check("ambiguous legacy milestone name creates no synthetic October section", [
    { count: 0, kind: "milestone" }, { count: 0, kind: "milestone" },
  ], await evaluate(`([...document.querySelectorAll('[data-real-projects-view=true] details[data-month-name="Oct 2026 — Monthly Closing"]')].map((row) => ({ count: Number(row.dataset.taskCount), kind: row.dataset.sectionKind })))`));
  check("unique legacy milestone-name task follows the supported unique-name policy", true, (await collisionTasks()).includes("Unique legacy milestone task"));
  await evaluate("document.querySelector('[data-real-projects-view=true] .acc-task').click()");
  check("stable-ID task interaction remains wired", 9001, await evaluate("window.__uid1710SelectedTask"));
  await evaluate("document.querySelectorAll('[data-real-projects-view=true] .proj-svc-tab')[1].click()");
  await waitFor(async () => (await collisionTasks())[0] === "Project 901 task", "same-name project tab switch");
  check("real ProjectsView and ProjectMonthSections isolate project 901 by stable IDs", ["Project 901 task"], await collisionTasks());
  check("same-name collision renders one task rather than cross-project contamination", 1, (await collisionTasks()).length);
  check("ambiguous legacy project-name-only task is excluded from both same-name projects", false, (await evaluate("document.querySelector('[data-real-projects-view=true]').textContent")).includes("Ambiguous legacy task"));
  console.log(`UID 1710 project-month browser matrix: ${pass}/${pass} checks pass`);
} finally {
  try { cdp?.ws?.close(); } catch {}
  for (const process of [browser, vite]) { if (process && !process.killed) { process.kill("SIGTERM"); await Promise.race([once(process, "exit"), wait(1500)]).catch(() => {}); } }
  if (fixtureApi.listening) await new Promise((resolve) => fixtureApi.close(resolve));
  fs.rmSync(profile, { recursive: true, force: true });
}
