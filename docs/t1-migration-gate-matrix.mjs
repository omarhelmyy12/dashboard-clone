// P0.1 / #1187 — the wouldGoDark gate on the drop-stored-clientname migration. The strip must ABORT
// (fail loud, not recorded, nothing changed) when a CLIENT account carries a clientName but no valid
// clientId, and RUN normally when every client is provisioned. Integration test: the migration runs at
// server startup, so we boot the real server against a seeded store and inspect the store + ledger.
//
// ISOLATED. Mock Odoo on loopback; isolated DATA_DIR/SESSION_DIR; never contacts 144.21.58.183.
// Non-vacuity: on the parent (no gate) the un-provisioned client's clientName is STRIPPED and the
// migration is recorded — run against the parent (git checkout <parent> -- server/index.js) to see
// the CaseA checks flip.
//   Run: node docs/t1-migration-gate-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MOCK_PORT = 5105, API_PORT = 5104, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const MIG = "2026-07-drop-stored-clientname";

// Minimal mock Odoo so the server boots cleanly (the migration itself is store-only and needs no Odoo).
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try { const { params } = JSON.parse(body || "{}"); if (params?.service === "common") out = 2; else if (params?.method === "execute_kw") out = []; } catch {}
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const acct = (id, email, roleKey, extra = {}) => ({ id, name: email, email, role: roleKey, roleKey, allowedPages: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "gate", ...extra });

async function bootAndInspect(seed) {
  const DATA_DIR = path.join(os.tmpdir(), "kozman-gate-data");
  const SESSION_DIR = path.join(os.tmpdir(), "kozman-gate-sessions");
  for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(seed, null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([], null, 2)); // migration NOT pre-recorded → it attempts to run
  const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
    ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
  const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
  const ok = await up();
  await new Promise((r) => setTimeout(r, 300)); // let the startup migration's writes settle
  const accounts = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"));
  const ledger = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "role-migrations.json"), "utf8"));
  srv.kill();
  await new Promise((r) => setTimeout(r, 150));
  if (!ok) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-20).join("\n")); process.exit(2); }
  return { accounts, ledger, boot };
}

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
const nameOf = (accts, id) => (accts.find((a) => a.id === id) || {}).clientName;

// ── CASE A: an un-provisioned client is present → the gate must ABORT ────────────────────────────────
{
  const seedA = [
    acct(1, "admin@c.test", "admin"),
    acct(2, "acme@c.test", "client", { clientName: "Acme Audit", clientId: null }),  // WOULD GO DARK
    acct(3, "beta@c.test", "client", { clientName: "Beta Corp", clientId: 502 }),    // provisioned
    acct(4, "emp@c.test", "employee", { clientName: "Stray Staff Name" }),           // orphan staff name — must NOT trigger the gate
  ];
  const A = await bootAndInspect(seedA);
  check("A: un-provisioned client's clientName PRESERVED", "Acme Audit", nameOf(A.accounts, 2));  // parent: undefined (stripped)
  check("A: migration NOT recorded (aborted)", false, A.ledger.includes(MIG));                     // parent: true
  check("A: abort message names the offender", true, /ABORTED/.test(A.boot) && A.boot.includes("acme@c.test"));
  check("A: gate did NOT flag the provisioned client", false, A.boot.includes("beta@c.test"));
  check("A: gate did NOT flag the staff account", false, A.boot.includes("emp@c.test"));
}

// ── CASE B: every client is provisioned → the gate passes, the strip RUNS ────────────────────────────
{
  const seedB = [
    acct(1, "admin@c.test", "admin"),
    acct(3, "beta@c.test", "client", { clientName: "Beta Corp", clientId: 502 }),    // provisioned
    acct(4, "emp@c.test", "employee", { clientName: "Stray Staff Name" }),           // orphan staff name — stripped fine
  ];
  const B = await bootAndInspect(seedB);
  check("B: provisioned client's clientName STRIPPED", "undefined", String(nameOf(B.accounts, 3)));
  check("B: staff orphan clientName STRIPPED too", "undefined", String(nameOf(B.accounts, 4)));
  check("B: migration RECORDED (ran)", true, B.ledger.includes(MIG));
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 48)} want=${pad(r.want, 12)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
mock.close();
process.exit(pass === results.length ? 0 : 1);
