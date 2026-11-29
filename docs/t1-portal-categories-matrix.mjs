// T1.5 — per-contact portal CATEGORIES: the grant field. Enforced NOWHERE yet; this ticket only stores
// and returns the value, so the portal must behave exactly as it did.
//
// THE PROPERTY MOST LIKELY TO BE GOT WRONG is the null-vs-empty cliff:
//   null / absent  => "not set"        => the DEFAULT (both sections)
//   []             => "ticked nothing" => grant NOTHING
// They are different answers. A single `|| null` on the write path would silently convert a deliberate
// [] into a FULL grant — an access-widening bug that no status code would reveal. Every assertion below
// reads the STORED value back, never the response of the call that wrote it.
//
// ISOLATED: mock Odoo on loopback; real server on an isolated port/DATA_DIR/SESSION_DIR. Never contacts
// 144.21.58.183. Non-vacuity: on the parent the field is not accepted at all (always undefined).
//   Run: node docs/t1-portal-categories-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-cat-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-cat-sessions");
const MOCK_PORT = 5141, API_PORT = 5140, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const ACME = 501;

const partners = [{ id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] }];
const MODELS = { "res.partner": () => partners };
const FIELDS = { "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id"] };
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = [];
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args; // method is index 4
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = Object.fromEntries((FIELDS[model] || ["id"]).map((f) => [f, { type: "char", string: f }]));
        else if (method === "read") out = all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id)));
        else if (method === "search_read") out = all;
        else if (method === "create") out = 9001;
        else out = [];
      } else out = true;
    } catch {}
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
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  { id: 1, name: "Admin", email: "kozman@faroukkozman.net", role: "admin", roleKey: "admin", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "cat" },
  { id: 2, name: "Existing Client", email: "existing@client.test", role: "client", roleKey: "client", allowedPages: null, clientId: ACME, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "cat" },
], null, 1));
// The account-id high-water mark, as a deployment that has already issued an account carries it.
// Without it a populated store IS the loss case, and the server refuses to create accounts there —
// deliberate, and driven on purpose by the SEQUENCE class in
// docs/settings-identity-and-recovery-matrix.mjs.
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"),
  JSON.stringify({ highWater: JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"))
    .reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) }, null, 1));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
const jars = {};
async function as(email, method, url, body) {
  if (!jars[email]) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) }); jars[email] = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: jars[email] }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
// STORED state, read back — never the response of the write itself.
const stored = async (email) => ((await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/accounts")).json.accounts || []).find((a) => a.email === email) || {};
const shape = (v) => (v === undefined ? "undefined" : v === null ? "null" : Array.isArray(v) ? `[${v.join(",")}]` : String(v));

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }
const invite = (email, roleKey, extra) => as("kozman@faroukkozman.net", "POST", "/integrations/odoo/invites", { name: email, email, role: roleKey, roleKey, clientId: roleKey === "client" ? ACME : null, ...extra });

// ── THE CLIFF ────────────────────────────────────────────────────────────────────────────────────────
{
  const a = await invite("both@client.test", "client", {});                              // field absent
  check("absent => stored null (means DEFAULT: both)", 200, a.status);
  check("  stored value", "null", shape((await stored("both@client.test")).portalCategories)); // parent: undefined

  await invite("none@client.test", "client", { portalCategories: [] });                   // ticked nothing
  check("EMPTY array stays [] (NOT defaulted to both)", "[]", shape((await stored("none@client.test")).portalCategories));

  await invite("coll@client.test", "client", { portalCategories: ["collection"] });
  check("single category stored verbatim", "[collection]", shape((await stored("coll@client.test")).portalCategories));
}

// ── sanitising, both directions ──────────────────────────────────────────────────────────────────────
{
  await invite("dirty@client.test", "client", { portalCategories: ["collection", "bogus", "collection", "progress"] });
  check("unknown dropped + de-duplicated", "[collection,progress]", shape((await stored("dirty@client.test")).portalCategories));

  await invite("nonarr@client.test", "client", { portalCategories: "collection" });       // a string, not an array
  check("NON-array collapses to null (not [])", "null", shape((await stored("nonarr@client.test")).portalCategories));

  await invite("staff@client.test", "employee", { portalCategories: ["collection"] });
  check("staff role never stores categories", "null", shape((await stored("staff@client.test")).portalCategories));
}

// ── the presence guard on edit, and the demotion case ────────────────────────────────────────────────
{
  const target = (await stored("coll@client.test")).id;
  await as("kozman@faroukkozman.net", "PUT", `/integrations/odoo/accounts/${target}`, { name: "Renamed Only" });
  check("edit WITHOUT the field leaves it untouched", "[collection]", shape((await stored("coll@client.test")).portalCategories));

  await as("kozman@faroukkozman.net", "PUT", `/integrations/odoo/accounts/${target}`, { portalCategories: [] });
  check("edit CAN set it to [] (revoke everything)", "[]", shape((await stored("coll@client.test")).portalCategories));

  const demote = (await stored("dirty@client.test")).id;
  await as("kozman@faroukkozman.net", "PUT", `/integrations/odoo/accounts/${demote}`, { roleKey: "employee", portalCategories: ["collection"] });
  check("demoting a client to staff clears categories", "null", shape((await stored("dirty@client.test")).portalCategories));
}

// ── THE INVARIANT: a non-client NEVER holds categories, by ANY route, sent or omitted ────────────────
// Both writers assign roleKey, so both can DEMOTE. The audit found the invite route skipping the write
// entirely for a non-client role, leaving a stale grant that a later promotion resurrects.
{
  // (a) demotion via RE-INVITE (the account must be re-invitable, i.e. not active)
  await invite("reinv@client.test", "client", { portalCategories: ["collection"] });
  check("re-invite target starts with a grant", "[collection]", shape((await stored("reinv@client.test")).portalCategories));
  const dem = await invite("reinv@client.test", "employee", {}); // demote, field OMITTED
  check("re-invite demotion accepted", 200, dem.status);
  check("re-invite demotion CLEARS categories", "null", shape((await stored("reinv@client.test")).portalCategories));
  // and the promotion that used to resurrect the stale grant now finds nothing to resurrect
  const back = (await stored("reinv@client.test")).id;
  await as("kozman@faroukkozman.net", "PUT", `/integrations/odoo/accounts/${back}`, { roleKey: "client" });
  check("re-promoting does NOT resurrect a stale grant", "null", shape((await stored("reinv@client.test")).portalCategories));

  // (b) demotion via PUT while OMITTING the field
  await invite("putdem@client.test", "client", { portalCategories: ["progress"] });
  const pd = (await stored("putdem@client.test")).id;
  await as("kozman@faroukkozman.net", "PUT", `/integrations/odoo/accounts/${pd}`, { roleKey: "employee" }); // field omitted
  check("PUT demotion with the field OMITTED still clears", "null", shape((await stored("putdem@client.test")).portalCategories));
}

// ── T1.5 GRANTS ONLY: nothing is enforced yet ────────────────────────────────────────────────────────
{
  // T1.6-a has since ARRIVED, so this is no longer "nothing is enforced". It still holds, and still says
  // something worth saying: `existing@client.test` has NO categories stored, which means "not set" =>
  // the DEFAULT => the full payload. If a `|| []` ever crept onto the read path this would flip to a
  // withheld scope. The enforcement itself is proved in docs/t1-portal-read-enforcement-matrix.mjs.
  const noneId = (await stored("none@client.test")).id;
  check("the []-granted client exists", true, Number.isFinite(Number(noneId)));
  const d = (await as("existing@client.test", "GET", "/integrations/odoo/data")).json;
  check("no stored grant => default => normal client scope", "client", d.scoped);
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 50)} want=${pad(r.want, 22)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
