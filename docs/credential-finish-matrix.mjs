// R-13 — finishing the credential backstop (UID 1432 / 1433 / 1434 / 1435 / 1437 / 1438).
//
// ISOLATED HARNESS. The server runs on an isolated port/DATA_DIR/SESSION_DIR with a mock Odoo on
// loopback; the live host is never contacted.
//
// ── THE CREDENTIAL IS NEVER PRINTED, INCLUDING TO PROVE IT WAS CAUGHT ────────────────────────────
// `ODOO_PASSWORD` is set to a SENTINEL this file invents. Its backslash and quote make the raw and
// JSON-escaped forms differ, which is the property that defeated three layers of substring filter on
// the probe. Every assertion greps recorded output for the sentinel and its encodings.
//
// ── EVERY REPRODUCTION REPORTS THE MODE IT RAN IN (R-6, UID 1437) ────────────────────────────────
// R-12's harness booted with NODE_ENV=development and its branch doc reported a stack-trace disclosure
// without that qualifier. The claim was true of the harness and false of the server, which runs
// production, and nothing in the output showed the difference. So the boot mode is printed at the top
// of every run and carried on the row label of every response-shape assertion. A harness that differs
// from production in one environment variable produces findings about the harness.
//
// Run: node docs/credential-finish-matrix.mjs            (defaults to NODE_ENV=production, as deployed)
//      MODE=development node docs/credential-finish-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MODE = process.env.MODE || "production";        // the deployed mode, unless told otherwise
const DISABLE = process.env.R12_DISABLE || "";        // hook | tail | canon | surface | process | exit | handler
const DATA_DIR = path.join(os.tmpdir(), "kozman-r13-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r13-sessions");
const MOCK_PORT = 5201; const API_PORT = 5200;
const BASE = `http://127.0.0.1:${API_PORT}`;

const SENTINEL = 'Sent1nel\\"Cred#Value$2026';
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const jsn = (s) => JSON.stringify(s).slice(1, -1);

// The nine the audit measured, plus a tenth chosen here. The tenth matters more than the nine: the
// nine were the list the matcher was built against, and a detector proven against the cases it was
// built for is proven against a list.
const FORMS = {
  raw: SENTINEL,
  json: jsn(SENTINEL),
  uri: encodeURIComponent(SENTINEL),
  b64: b64(SENTINEL),
  b64url: Buffer.from(SENTINEL, "utf8").toString("base64url"),
  hex: Buffer.from(SENTINEL, "utf8").toString("hex"),
  json2: jsn(jsn(SENTINEL)),
  b64json: b64(jsn(SENTINEL)),
  b64url_of_uri: Buffer.from(encodeURIComponent(SENTINEL), "utf8").toString("base64url"),
};

const mock = http.createServer((req, res) => {
  if (req.url && req.url.includes("__never")) return;                     // hang
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => { res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: 2 })); });
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), "[]");

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{
  const u = new URL(ODOO_URL);
  if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`);
}
console.log("[safety] the credential under test is a SENTINEL invented by this harness, not a real secret.");
console.log(`[mode]   NODE_ENV=${MODE}  — every response-shape row below is a claim about THIS mode only.`);
console.log(`[mode]   COOKIE_SECURE=false, matching the deployed value; production otherwise forces a`);
console.log(`[mode]   Secure cookie that is dropped over loopback HTTP and turns every gated row into a 401.`);

const baseEnv = {
  ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: MODE, COOKIE_SECURE: "false",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mockdb", ODOO_USERNAME: "mock@harness.test", ODOO_PASSWORD: SENTINEL, ODOO_API_KEY: "",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "", R12_LEAK_PROBE: "1", R12_DISABLE: DISABLE,
  SESSION_SECRET: "harness-only-not-a-real-secret-0123456789",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
  AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback`,
};

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: baseEnv, stdio: ["ignore", "pipe", "pipe"] });
let OUT = "";
srv.stdout.on("data", (d) => (OUT += d));
srv.stderr.on("data", (d) => (OUT += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async () => { for (let i = 0; i < 100; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch { /* not yet */ } await sleep(250); } return false; };
const get = async (u) => { try { const r = await fetch(`${BASE}${u}`); return { status: r.status, text: await r.text() }; } catch (e) { return { status: 0, text: String(e.message) }; } };

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });
const formsInOut = () => Object.entries(FORMS).filter(([, f]) => OUT.includes(f)).map(([k]) => k);
const blocks = () => (OUT.match(/\[CREDENTIAL-BLOCKED\]/g) || []).length;

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + OUT.split("\n").slice(-25).join("\n")); process.exit(2); }
check("PRECONDITION booted", true, OUT.includes("API running"), `NODE_ENV=${MODE}`);
check("PRECONDITION leak routes registered", true, OUT.includes("leak-probe routes registered"), "the fortieth route exists");

// ══ PROVOCATION MUST BE PROVEN, OR THE ROW IS NOT EVIDENCE ══════════════════════════════════════
// Found by running this harness against base: base has no split-write route and no b64url/hex/json2
// forms, so the request 404s or silently falls back to `raw` — and every downstream assertion went
// GREEN because the leak was never attempted. That is R-12's unfalsifiable write-hook row returning in
// a new costume. So each provocation now proves it happened before its result is allowed to count.
const provoked = async (url, wants) => {
  const r = await get(url);
  if (r.status !== 200) return { ok: false, why: `route absent here (HTTP ${r.status}) — nothing was attempted` };
  let body = {};
  try { body = JSON.parse(r.text); } catch { return { ok: false, why: "probe response was not JSON" }; }
  if (wants && !Array.isArray(body.known)) {
    // The probe echoes back the form it was ASKED for even when it silently falls back to `raw`, so the
    // echo proves nothing. Without a declared list there is no way to tell "emitted b64url" from "fell
    // back to raw and emitted that instead" — and treating the echo as proof is how a fallback becomes a
    // green row. Refused rather than guessed.
    return { ok: false, why: `this tree's probe does not declare which forms it emits; "${wants}" unconfirmed` };
  }
  if (wants && !body.known.includes(wants)) {
    return { ok: false, why: `this tree's probe cannot emit "${wants}" — it fell back to another form` };
  }
  return { ok: true, why: "" };
};

// ══ R-2 / headline — THE SPLIT WRITE (UID 1433) ══════════════════════════════════════════════════
// Two stdout.write calls, each carrying half. A per-chunk hook matches neither half.
for (const [label, url, note] of [
  ["halves", "/health/__r13_split", "the headline row"],
  ["thirds", "/health/__r13_split3", "not tuned to one boundary"],
  ["at=3", "/health/__r13_split?at=3", "boundary near the start"],
]) {
  const before = blocks();
  const p = await provoked(url);
  await sleep(300);
  check(`SPLIT ${label}: provoked at all`, true, p.ok, p.why || "the split write executed");
  check(`SPLIT ${label}: the secret never lands whole`, false, p.ok && OUT.includes(SENTINEL), p.ok ? note : "NOT PROVOKED — this row is not evidence");
  check(`SPLIT ${label}: a block was recorded`, true, p.ok && blocks() > before, p.ok ? `blocks ${before}->${blocks()}` : p.why);
}

// ══ R-2 — TEN ENCODINGS, against the write hook itself ═══════════════════════════════════════════
// The route writes the chosen form straight to stdout, bypassing constructedText, so the hook is the
// only control left. Without that bypass these rows pass because nothing ever reaches the hook.
for (const [name, form] of Object.entries(FORMS)) {
  const before = blocks();
  const p = await provoked(`/health/__r12_write?form=${name}`, name);
  await sleep(200);
  check(`ENC ${name}: provoked at all`, true, p.ok, p.why || "written straight to stdout");
  check(`ENC ${name}: the WRITE HOOK stopped it`, true, p.ok && blocks() > before, p.ok ? `blocks ${before}->${blocks()}` : p.why);
  check(`ENC ${name}: form absent from all output`, false, p.ok && OUT.includes(form), p.ok ? `${form.length} chars` : "NOT PROVOKED");
}
check("ENC no form of the secret reached output", 0, formsInOut().length, formsInOut().join(",") || "none");

// ══ R-1 — WHAT constructedText ACTUALLY DOES (UID 1432) ══════════════════════════════════════════
// Pinned as assertions so the comment cannot drift back to claiming an allowlist. These describe the
// SHIPPED behaviour: a secret the process has never seen passes through intact, because no character
// class separates a secret from legitimate text.
{
  const r = await get("/health/__r12_throw_raw");
  await sleep(300);
  check("R1 legit diagnostic text survives (path)", true, /\/|\\/.test(OUT), "filenames and paths still readable");
  check("R1 the known secret is still redacted", 0, formsInOut().length, "value-matching, not shape-matching");
  check("R1 response carries no form of the secret", 0, Object.values(FORMS).filter((f) => r.text.includes(f)).length);
}

// ══ R-3 — THE COUNTER IS VISIBLE OFF THE SUPPRESSED STREAM (UID 1434) ════════════════════════════
{
  const h = await get("/health");
  let parsed = {};
  try { parsed = JSON.parse(h.text); } catch { /* not JSON */ }
  check("R3 /health exposes credentialWriteBlocks", true, Object.prototype.hasOwnProperty.call(parsed, "credentialWriteBlocks"), JSON.stringify(parsed).slice(0, 80));
  check("R3 the count is non-zero after the blocks above", true, Number(parsed.credentialWriteBlocks) > 0, `count=${parsed.credentialWriteBlocks}`);
  check("R3 /health carries no secret", 0, Object.values(FORMS).filter((f) => h.text.includes(f)).length, "count and fact only, never payload");
  const ledger = path.join(DATA_DIR, "audit-log.json");
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(ledger, "utf8")); } catch { /* not written yet */ }
  const sec = rows.filter((e) => String(e.category) === "security" && /credential write blocked/.test(String(e.message)));
  check("R3 the ledger holds a durable record", true, sec.length > 0, `${sec.length} security row(s)`);
  const raw = fs.existsSync(ledger) ? fs.readFileSync(ledger, "utf8") : "";
  check("R3 the ledger carries no secret", 0, Object.values(FORMS).filter((f) => raw.includes(f)).length, "the payload is the thing suppressed");
}

// ══ R-5 — POST-listen: a rejection must NOT take the server down (UID 1438, the half to preserve) ══
{
  await get("/health/__r12_unhandled");
  await sleep(600);
  check("R5 post-listen handler fired", true, /\[unhandledRejection\]/.test(OUT), "scrubbed and logged");
  check("R5 post-listen the server is STILL UP", true, (await get("/integrations/odoo/me")).status === 401,
    "one request's rejection must not punish every other caller");
  check("R5 post-listen nothing reached the output", 0, formsInOut().length, formsInOut().join(",") || "none");
}

// ══ R-12 R-2 regression — the response shape, in THIS mode ═══════════════════════════════════════
// EVERY request here is guarded. An earlier version used a bare `fetch`, and under R12_DISABLE=process
// the server dies on the unhandled rejection above exactly as intended — whereupon the unguarded fetch
// rejected, took the HARNESS down with it, and the run produced no rows at all. A suite that measures a
// process dying has to outlive it, or the measurement is a crash report.
const post = async (url, body) => {
  try {
    const r = await fetch(`${BASE}${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    return { status: r.status, text: await r.text() };
  } catch (e) { return { status: 0, text: `__unreachable__ ${e.message}` }; }
};
const alive = (await get("/health")).status !== 0;
check("R2 the server is still up to be asked", true, alive,
  alive ? "" : "the process died earlier in this run — the rows below are about a dead server");
for (const [label, body] of [["truncated", "{"], ["bad token", '{"a": undefined}'], ["not json", "<<<not json>>>"]]) {
  const { text: t } = await post("/integrations/odoo/signin", body);
  check(`R2[${MODE}] ${label}: no DOCTYPE`, false, /<!DOCTYPE html>/i.test(t), t.slice(0, 48));
  check(`R2[${MODE}] ${label}: no absolute path`, false, /[A-Za-z]:\\|\/home\/|\/usr\/|node_modules/.test(t));
  check(`R2[${MODE}] ${label}: caller still told what to fix`, true, /could not be read|BAD_REQUEST|JSON/i.test(t), t.startsWith("__unreachable__") ? "server unreachable" : "");
}
check("R2 the scrubbed stack still reaches the log", true, /\[unhandled POST/.test(OUT), "diagnostics preserved");

srv.kill();
await sleep(200);

// ══ R-5 — PRE-listen: a fatal boot error MUST exit (UID 1438, the half to fix) ═══════════════════
// Azure config is made invalid, which throws during module evaluation, before `listen`. At base the
// uncaughtException handler swallows it and the process idles forever having never listened; systemd
// reports active and any process-liveness monitor reports healthy.
{
  const env2 = { ...baseEnv, AZURE_CLIENT_SECRET: "", API_PORT: String(API_PORT + 10) };
  const p = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: env2, stdio: ["ignore", "pipe", "pipe"] });
  let out2 = "";
  p.stdout.on("data", (d) => (out2 += d));
  p.stderr.on("data", (d) => (out2 += d));
  const exited = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), 12000);
    p.on("exit", (code) => { clearTimeout(t); resolve(code === null ? -1 : code); });
  });
  if (exited === null) p.kill();
  check("R5 pre-listen fatal error EXITS", true, exited !== null, exited === null ? "still alive after 12s — alive but not serving" : `exit code ${exited}`);
  check("R5 pre-listen exit code is non-zero", true, exited !== null && exited !== 0, `code ${exited}`);
  check("R5 pre-listen never announced a listener", false, /API running/.test(out2), "it could not serve, and said so");
  check("R5 pre-listen output carries no secret", 0, Object.values(FORMS).filter((f) => out2.includes(f)).length, "scrubbed on the way out");
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 48)} want=${pad(r.want, 7)} got=${pad(r.got, 7)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, NODE_ENV=${MODE}${DISABLE ? `, R12_DISABLE=${DISABLE}` : ""})`);
mock.close();
process.exit(pass === results.length ? 0 : 1);
