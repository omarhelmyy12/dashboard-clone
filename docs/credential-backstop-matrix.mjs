// R-12 — the credential backstop (UID 1299 / 1300 / 1302).
//
// ISOLATED HARNESS. The server runs on an isolated port/DATA_DIR/SESSION_DIR with a mock Odoo on
// loopback; the live host is never contacted.
//
// ── THE CREDENTIAL IS NEVER PRINTED, INCLUDING TO PROVE IT WAS CAUGHT ────────────────────────────
// `ODOO_PASSWORD` is set to a SENTINEL that stands in for a real secret. Every assertion greps the
// recorded output for the sentinel and its encodings. The sentinel is deliberately shaped like a
// credential (long, mixed case, punctuation that re-encodes) so the encoding assertions are real, and
// it appears in this file and in the harness output only as a value the harness itself invented.
//
// ASSERTIONS ARE ON RECORDED OUTPUT — captured stdout, captured stderr, and response bodies. Never on
// the absence of a crash, never on reading the source.
//
// Run: node docs/credential-backstop-matrix.mjs
//
// Ticket 1886: every run takes free ports and its own scratch folders, and waits for its server to exit before it
// exits itself. It used fixed ports (5180/5181) and folders and exited while its server was still shutting down, so
// the next run could meet the old server on the port (or its own mock could not bind) and hang.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "kozman-r12-"));
const DATA_DIR = path.join(SCRATCH, "data");
const SESSION_DIR = path.join(SCRATCH, "sessions");
// A port the OS reports free right now (bound to 0, read, released).
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.unref(); probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});


// The stand-in. Backslash and quote are what defeated three layers of substring filter on the probe:
// JSON.stringify turns them into escapes, so the raw form and the serialised form differ.
const SENTINEL = 'Sent1nel\\"Cred#Value$2026';
const FORMS = {
  raw: SENTINEL,
  json: JSON.stringify(SENTINEL).slice(1, -1),
  uri: encodeURIComponent(SENTINEL),
  b64: Buffer.from(SENTINEL, "utf8").toString("base64"),
};

// A mock that ACCEPTS a connection but never answers, so the 1ms-timeout leak routes reject with an
// axios error carrying the serialised request body — which is the shape the whole ticket is about.
const mock = http.createServer((req, res) => {
  if (req.url && req.url.includes("__never")) return;      // hang
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 2 }));
  });
});
await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(0, "127.0.0.1", resolve); });
const MOCK_PORT = mock.address().port;
let API_PORT = await freePort();
while (API_PORT === MOCK_PORT) API_PORT = await freePort();
const BASE = `http://127.0.0.1:${API_PORT}`;

for (const d of [DATA_DIR, SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
console.log(`[safety] the credential under test is a SENTINEL invented by this harness, not a real secret.`);

const DISABLE = process.env.R12_DISABLE || "";   // "hook" | "process" | "handler" — the fail-when-disabled runs
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mockdb", ODOO_USERNAME: "mock@harness.test", ODOO_PASSWORD: SENTINEL, ODOO_API_KEY: "",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "", R12_LEAK_PROBE: "1", R12_DISABLE: DISABLE,
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
const srvExited = new Promise((resolve) => { if (srv.exitCode !== null || srv.signalCode !== null) resolve(); else srv.once("exit", () => resolve()); });
// The end of every run: the server is stopped AND gone (SIGKILL after 5s), the mock's hanging connections dropped,
// and the scratch folders removed, before the exit code is given.
async function finish(code) {
  if (srv.exitCode === null && srv.signalCode === null) {
    srv.kill();
    const killed = await Promise.race([srvExited.then(() => true), new Promise((r) => setTimeout(() => r(false), 5000))]);
    if (!killed) { srv.kill("SIGKILL"); await srvExited; }
  }
  mock.closeAllConnections();
  await new Promise((r) => mock.close(() => r()));
  try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  process.exit(code);
}
// The backstop: a run that is still going after 3 minutes stops, says so, and still shuts its server down.
setTimeout(() => { console.error("TIMED OUT: the run took over 3 minutes"); finish(2); }, 180000).unref();
let OUT = "";                                   // captured stdout + stderr, the subject of every assertion
srv.stdout.on("data", (d) => (OUT += d));
srv.stderr.on("data", (d) => (OUT += d));

const up = async () => { for (let i = 0; i < 100; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`, { signal: AbortSignal.timeout(5000) }); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
// Every request is bounded: an answer that never comes is a status 0 row, never a hung run.
const get = async (url, opts) => { try { const r = await fetch(`${BASE}${url}`, { signal: AbortSignal.timeout(15000), ...opts }); const t = await r.text(); return { status: r.status, text: t }; } catch (e) { return { status: 0, text: String(e.message) }; } };

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });
const outHasAnyForm = () => Object.entries(FORMS).filter(([, f]) => OUT.includes(f)).map(([k]) => k);

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + OUT.split("\n").slice(-25).join("\n")); await finish(2); }

check("PRECONDITION server booted", true, OUT.includes("API running"), "if this fails nothing below is meaningful");
check("PRECONDITION leak routes registered", true, OUT.includes("leak-probe routes registered"), "the fortieth route exists");

// ══ R-2 — a malformed body must disclose no stack, no path, no versions ══════════════════════════
// The three shapes the audit used.
const MALFORMED = [
  ["truncated object", "{"],
  ["bad token", "{\"a\": undefined}"],
  ["not json at all", "<<<not json>>>"],
];
for (const [label, body] of MALFORMED) {
  const r = await get("/integrations/odoo/signin", { method: "POST", headers: { "Content-Type": "application/json" }, body });
  const t = r.text;
  check(`R2 ${label}: no stack frames`, false, /\bat\s+\S+\s+\(/.test(t) || t.includes("    at "), t.slice(0, 60));
  check(`R2 ${label}: no absolute path`, false, /[A-Za-z]:\\|\/home\/|\/usr\/|node_modules/.test(t), t.slice(0, 60));
  check(`R2 ${label}: no library version`, false, /body-parser|raw-body|express@|\/lib\/read\.js/.test(t));
  check(`R2 ${label}: still tells the caller something`, true, /could not be read|BAD_REQUEST|JSON/i.test(t), t.slice(0, 70));
}
// BOTH DIRECTIONS — the scrubbed detail still reaches the LOG, or the handler gets removed for making
// debugging harder and the disclosure comes back with it.
check("R2 the stack still reaches the server log", true, /\[unhandled POST/.test(OUT), "diagnostics preserved");

// ══ R-1 — the fortieth route, caught by the backstop rather than by convention ═══════════════════
const beforeThrow = OUT.length;
const rawThrow = await get("/health/__r12_throw_raw");
await new Promise((r) => setTimeout(r, 400));
check("R1 fortieth route (throw raw axios err) answers safely", true, rawThrow.status >= 400 || rawThrow.status === 0, `status ${rawThrow.status}`);
check("R1 its RESPONSE carries no credential", 0, Object.values(FORMS).filter((f) => rawThrow.text.includes(f)).length);
check("R1 its LOG output carries no credential", 0, outHasAnyForm().length, outHasAnyForm().join(",") || "none");

await get("/health/__r12_log_object");
await new Promise((r) => setTimeout(r, 400));
check("R1 console.error(errorObject) leaks nothing", 0, outHasAnyForm().length, outHasAnyForm().join(",") || "none");

// ══ process handlers — force a genuine unhandled rejection carrying the credential ═══════════════
await get("/health/__r12_unhandled");
await new Promise((r) => setTimeout(r, 600));
check("PROC unhandledRejection handler fired", true, /\[unhandledRejection\]/.test(OUT), "handler exists and ran");
check("PROC nothing reached the output", 0, outHasAnyForm().length, outHasAnyForm().join(",") || "none");
check("PROC the server is still up", true, (await get("/integrations/odoo/me")).status === 401,
  "a rejection in one request must not take the process down");

// ══ FOUR ENCODINGS — against THE WRITE HOOK ITSELF ══════════════════════════════════════════════
// The route below writes the chosen encoding STRAIGHT to stdout, bypassing constructedText, so the hook
// is the only control left. Without that bypass these rows pass because nothing ever reaches the hook —
// which proves the layer above works and says nothing about the last line of defence.
for (const [name, form] of Object.entries(FORMS)) {
  const blocksBefore = (OUT.match(/\[CREDENTIAL-BLOCKED\]/g) || []).length;
  await get(`/health/__r12_write?form=${name}`);
  await new Promise((r) => setTimeout(r, 250));
  const blocksAfter = (OUT.match(/\[CREDENTIAL-BLOCKED\]/g) || []).length;
  check(`ENC ${name}: the WRITE HOOK stopped it`, true, blocksAfter > blocksBefore, `blocks ${blocksBefore}->${blocksAfter}`);
  check(`ENC ${name}: form absent from all output`, false, OUT.includes(form), `${form.length} chars`);
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 48)} want=${pad(r.want, 8)} got=${pad(r.got, 8)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}${DISABLE ? `, R12_DISABLE=${DISABLE}` : ""})`);
await finish(pass === results.length ? 0 : 1);
