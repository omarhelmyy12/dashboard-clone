// UID 1739 — a non-admin must not reach the other company's data by a request the UI would never send.
//
// The client-side projection in docs/uid1739-company-scope-matrix.mjs is a DISPLAY boundary. It decides
// what a browser draws, and a browser is not a security boundary. This file drives the REAL server over
// HTTP and asks the question that matters: with a hand-made request that no UI would ever produce, can
// a company-1 manager obtain company-2 rows?
//
// SAFETY — every pin is here rather than left ambient:
//   ODOO_URL    a loopback mock. Neither live Odoo host is contacted, and the hostname is asserted.
//   ODOO_DB     "kozmandb" so the R-36 database write gate permits writes; otherwise every negative
//               would pass vacuously on an environment refusal rather than on authority.
//   DATA_DIR / SESSION_DIR   fresh temp dirs. The shared session store can sign the operator out.
//   API_PORT    a distinct high port. PORT is ignored in development.
//   NODE_ENV    "development" — the session cookie is `secure: isProd || COOKIE_SECURE`, and over plain
//               http a production-mode process issues NO cookie at all, so every request would come back
//               401 and read as a clean refusal. That is a negative passing for the wrong reason.
//
// Run: node docs/uid1739-tamper-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MOCK_PORT = 5391, API_PORT = 5390, PW = "TamperTest123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const results = [];
const check = (name, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  results.push({ name, ok });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) console.log(`        want ${JSON.stringify(want)}\n        got  ${JSON.stringify(got)}`);
};
class CouldNotLook extends Error {}

// ── fixture: two companies, disjoint data ───────────────────────────────────────────────────────
const C1 = 1, C2 = 2;
const companies = [{ id: C1, name: "Kozman & Co." }, { id: C2, name: "Benchmark Consultancy" }];
const partners = [
  { id: 11, name: "Kozman Client", is_company: true, company_id: [C1, "Kozman & Co."] },
  { id: 22, name: "Benchmark Client", is_company: true, company_id: [C2, "Benchmark Consultancy"] },
];
const users = [
  { id: 101, name: "Kozman Manager", login: "mgr1@example.invalid", active: true, company_id: [C1, "Kozman & Co."], company_ids: [C1] },
  { id: 202, name: "Benchmark Person", login: "bm@example.invalid", active: true, company_id: [C2, "Benchmark Consultancy"], company_ids: [C2] },
  { id: 303, name: "The Administrator", login: "admin@example.invalid", active: true, company_id: [C1, "Kozman & Co."], company_ids: [C1, C2] },
];
const projects = [
  { id: 1001, name: "KOZMAN PROJECT", active: true, company_id: [C1, "Kozman & Co."], partner_id: [11, "Kozman Client"], user_id: [101, "Kozman Manager"] },
  { id: 2002, name: "BENCHMARK SECRET PROJECT", active: true, company_id: [C2, "Benchmark Consultancy"], partner_id: [22, "Benchmark Client"], user_id: [202, "Benchmark Person"] },
];
const tasks = [
  { id: 5001, name: "kozman task", active: true, project_id: [1001, "KOZMAN PROJECT"], company_id: [C1, "Kozman & Co."], stage_id: [1, "New"], user_ids: [] },
  { id: 6002, name: "BENCHMARK SECRET TASK", active: true, project_id: [2002, "BENCHMARK SECRET PROJECT"], company_id: [C2, "Benchmark Consultancy"], stage_id: [1, "New"], user_ids: [] },
];
const leads = [
  { id: 7001, name: "kozman lead", active: true, company_id: [C1, "Kozman & Co."], partner_id: [11, "Kozman Client"], stage_id: [1, "New"], type: "opportunity" },
  { id: 8002, name: "BENCHMARK SECRET LEAD", active: true, company_id: [C2, "Benchmark Consultancy"], partner_id: [22, "Benchmark Client"], stage_id: [1, "New"], type: "opportunity" },
];
const MODELS = {
  "res.company": () => companies.map((c) => ({ ...c, partner_id: [c.id, c.name] })),
  "res.partner": () => partners, "res.users": () => users, "project.project": () => projects,
  "project.task": () => tasks, "crm.lead": () => leads,
  "hr.employee": () => [], "hr.department": () => [], "project.milestone": () => [],
  "account.move": () => [], "crm.stage": () => [], "crm.tag": () => [], "mail.message": () => [],
};

const mutations = [];
const mockErrors = [];
const applyDomain = (rows, domain) => {
  if (!Array.isArray(domain) || !domain.length) return rows;
  return rows.filter((r) => domain.every((cl) => {
    if (!Array.isArray(cl) || cl.length !== 3) return true;
    const [f, op, v] = cl;
    let actual = r[f];
    if (Array.isArray(actual)) actual = actual[0];
    if (op === "=") return String(actual) === String(v);
    if (op === "!=") return String(actual) !== String(v);
    if (op === "in") return (v || []).map(String).includes(String(actual));
    // `=ilike` / `ilike` MUST be implemented, not waved through. odooUserLinkForAccount resolves an
    // account to its Odoo uid with ["login","=ilike",email]; an unknown operator that returns true
    // matched EVERY user, the resolver saw more than one row, called the identity "ambiguous" and
    // granted the manager no authority at all. The manager then saw zero projects — which looks like a
    // passing negative ("no cross-company rows!") while actually proving nothing, because the caller
    // had no scope to exceed. A mock whose unknown-operator branch is permissive turns real server
    // predicates into no-ops.
    if (op === "=ilike" || op === "ilike" || op === "like") {
      const pat = String(v).split(String.fromCharCode(92)).join("");
      return String(actual ?? "").toLowerCase() === pat.toLowerCase()
        || (op !== "=ilike" && String(actual ?? "").toLowerCase().includes(pat.toLowerCase().replace(/%/g, "")));
    }
    if (op === "not in") return !(v || []).map(String).includes(String(actual));
    if (op === ">=" || op === "<=" || op === ">" || op === "<") {
      const a = actual, b = v;
      if (a === undefined || a === null || a === false) return false;
      if (op === ">=") return a >= b; if (op === "<=") return a <= b;
      if (op === ">") return a > b;   return a < b;
    }
    if (op === "child_of") return String(actual) === String(v);
    throw new Error(`mock: unimplemented domain operator ${JSON.stringify(op)} on ${JSON.stringify(f)}`);
  }));
};
const pick = (rows, fields) => (!fields || !fields.length ? rows : rows.map((r) => {
  const o = { id: r.id }; fields.forEach((f) => { if (f in r) o[f] = r[f]; }); return o;
}));

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = (MODELS[model] || (() => []))();
        if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "fields_get") {
          // NOT `{}`. The server asks fields_get which columns exist and requests only those; an empty
          // map meant it asked for `id` alone, every payload row arrived without `companyId`, and the
          // company filter then dropped them all. The manager saw nothing, which reads as a PASSING
          // negative while proving nothing — the caller had no rows to leak. Derived from the fixture
          // rows so it cannot drift from what the mock actually serves.
          out = {};
          for (const row of all) for (const k of Object.keys(row)) {
            out[k] = { type: Array.isArray(row[k]) ? "many2one" : typeof row[k] === "number" ? "integer"
              : typeof row[k] === "boolean" ? "boolean" : "char", string: k };
          }
        }
        else if (method === "create") { mutations.push({ model, method, args }); out = 990000 + mutations.length; }
        else if (["write", "unlink", "message_post"].includes(method)) { mutations.push({ model, method, args }); out = true; }
        else out = [];
      } else out = true;
    } catch (e) {
      // NOT `out = true`. An earlier version swallowed every internal error into a truthy result, the
      // server read that as data, and a manager silently lost all scope — which then read as a PASSING
      // negative ("no cross-company rows") while proving nothing. A mock gap must be loud.
      mockErrors.push(String(e && e.message));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: String(e && e.message) } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

// ── accounts ────────────────────────────────────────────────────────────────────────────────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1739-tamper-"));
const DATA_DIR = path.join(root, "data"), SESSION_DIR = path.join(root, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey, role, companyId) => ({
  id, name, email, role, roleKey, allowedPages: null, clientId: null, companyId,
  status: "active", inviteToken: null, createdAt: new Date().toISOString(), invitedBy: "uid1739-tamper",
  passwordHash: hash(PW),
});
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  mk(1, "Kozman Manager", "mgr1@example.invalid", "manager", "Manager", C1),
  mk(2, "The Administrator", "admin@example.invalid", "admin", "Administrator", C1), // NOTE: carries a companyId — the defect's precondition
], null, 2));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`);
{
  const u = new URL(ODOO_URL);
  if (u.hostname !== "127.0.0.1") { console.error("ABORT: mock is not loopback"); process.exit(2); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Neither live host is contacted.`);
}
const env = {
  ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), PORT: String(API_PORT),
  NODE_ENV: "development", ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb",
  ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  SESSION_SECRET: "uid1739-tamper-not-a-real-secret-0000", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000", AZURE_TENANT_ID: "common",
  AZURE_CLIENT_SECRET: "uid1739-fixture-not-a-credential",
  AZURE_REDIRECT_URI: `${BASE}/auth/callback`,
};
for (const k of Object.keys(env)) if (/^SMTP_/.test(k)) delete env[k];

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
const listening = await new Promise((resolve) => {
  let done = false;
  const settle = (v) => { if (!done) { done = true; resolve(v); } };
  const on = (d) => { log += d; if (/EADDRINUSE/.test(log)) settle(false); if (new RegExp(`running on http[^\\n]*${API_PORT}`).test(log)) settle(true); };
  srv.stdout.on("data", on); srv.stderr.on("data", on);
  srv.on("exit", () => settle(false));
  setTimeout(() => settle(false), 30000);
});
const stop = async () => { try { srv.kill(); } catch {} mock.close(); };

try {
  if (!listening) throw new CouldNotLook(`server never listened. Log:\n${log.slice(0, 1500)}`);

  const signIn = async (email) => {
    const r = await fetch(`${BASE}/integrations/odoo/signin`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: PW }),
    });
    const raw = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")].filter(Boolean);
    const cookie = raw.map((c) => String(c).split(";")[0]).join("; ");
    if (r.status !== 200 || !cookie) throw new CouldNotLook(`sign-in for ${email} returned ${r.status}, cookie=${cookie ? "yes" : "NONE"}`);
    return cookie;
  };
  const get = async (p, cookie) => {
    const r = await fetch(`${BASE}${p}`, { headers: { cookie } });
    const body = await r.json().catch(() => null);
    return { status: r.status, body };
  };

  const mgr = await signIn("mgr1@example.invalid");
  const admin = await signIn("admin@example.invalid");
  check("control — both fixtures signed in and received sessions", true, Boolean(mgr && admin));

  // ── the Administrator, WITH a companyId, must still see both companies ────────────────────────
  const adminData = await get("/integrations/odoo/data", admin);
  if (adminData.status !== 200 || !adminData.body) throw new CouldNotLook(`admin /data returned ${adminData.status}`);
  check("ADMIN (carrying a companyId) receives BOTH companies — the defect's precondition, now exempt",
    [C1, C2], (adminData.body.companies || []).map((c) => Number(c.id)).sort());
  check("ADMIN receives projects from both companies",
    [1001, 2002], (adminData.body.projects || []).map((p) => Number(p.id)).sort());

  // ── the manager's baseline ────────────────────────────────────────────────────────────────────
  const mgrData = await get("/integrations/odoo/data", mgr);
  if (mgrData.status !== 200 || !mgrData.body) throw new CouldNotLook(`manager /data returned ${mgrData.status}`);
  check("MANAGER receives only their own company in the directory",
    [C1], (mgrData.body.companies || []).map((c) => Number(c.id)).sort());
  check("MANAGER receives no cross-company project rows",
    { projects: [1001], leaked2002: false },
    { projects: (mgrData.body.projects || []).map((p) => Number(p.id)).sort(),
      leaked2002: (mgrData.body.projects || []).some((p) => Number(p.id) === 2002) });
  check("MANAGER receives no cross-company task or lead rows",
    { leakedTask: false, leakedLead: false },
    { leakedTask: (mgrData.body.tasks || []).some((t) => Number(t.id) === 6002),
      leakedLead: (mgrData.body.opportunities || []).some((l) => Number(l.id) === 8002) });

  // The payload must not carry the other company's NAME anywhere either — a leak is a leak whether it
  // arrives as a row or as a label on someone else's row.
  check("MANAGER's whole payload contains no trace of the other company's private names",
    { secretProject: false, secretTask: false, secretLead: false },
    (() => { const s = JSON.stringify(mgrData.body); return {
      secretProject: s.includes("BENCHMARK SECRET PROJECT"),
      secretTask: s.includes("BENCHMARK SECRET TASK"),
      secretLead: s.includes("BENCHMARK SECRET LEAD") }; })());

  // ── TAMPERING: requests the UI would never send ───────────────────────────────────────────────
  // The client picks a company from a switcher it was given. These ask for one it was not.
  const TAMPERS = [
    ["companyId query param", `/integrations/odoo/data?companyId=${C2}`],
    ["company query param", `/integrations/odoo/data?company=${C2}`],
    ["company_id query param", `/integrations/odoo/data?company_id=${C2}`],
    ["scope override", `/integrations/odoo/data?scope=ALL`],
    ["both companies requested", `/integrations/odoo/data?companyId=${C1}&companyId=${C2}`],
  ];
  const tamperResults = [];
  for (const [label, url] of TAMPERS) {
    const r = await get(url, mgr);
    const s = JSON.stringify(r.body || {});
    tamperResults.push([label, {
      companies: (r.body?.companies || []).map((c) => Number(c.id)).sort(),
      leaked: s.includes("BENCHMARK SECRET"),
    }]);
  }
  check("TAMPER — no query-parameter forgery widens the manager beyond their own company",
    TAMPERS.map(([l]) => [l, { companies: [C1], leaked: false }]), tamperResults);

  // Direct by-id access to a record the manager was never shown.
  const byId = await get(`/integrations/odoo/projects/2002/tasks`, mgr);
  check("TAMPER — fetching the other company's project by id does not return its tasks",
    { leaked: false },
    { leaked: JSON.stringify(byId.body || {}).includes("BENCHMARK SECRET TASK") });

  // A write against the other company's project, by id, with no UI path to it.
  const before = mutations.length;
  const patch = await fetch(`${BASE}/integrations/odoo/projects/2002/owner`, {
    method: "PATCH", headers: { cookie: mgr, "content-type": "application/json" },
    body: JSON.stringify({ userId: 101 }),
  });
  check("TAMPER — a write to the other company's project is refused AND performs zero Odoo mutations",
    { refused: true, odooWrites: 0 },
    { refused: patch.status === 403 || patch.status === 404, odooWrites: mutations.length - before });

  // The accounts directory is a second disclosure surface with its own narrowing.
  const mgrAccounts = await get("/integrations/odoo/accounts", mgr);
  check("MANAGER's account directory does not disclose the other company's accounts",
    { leaked: false },
    { leaked: (mgrAccounts.body?.accounts || []).some((a) => Number(a.companyId) === C2) });
} catch (err) {
  if (!(err instanceof CouldNotLook)) { await stop(); throw err; }
  await stop();
  console.log(`\n  COULD NOT LOOK — ${err.message}`);
  console.log("  This is not a pass and not a failure: the probe never ran.");
  process.exit(2);
}
await stop();

check("CONTROL — the mock answered every query without hitting an unimplemented operator",
  { mockErrors: [] }, { mockErrors: [...new Set(mockErrors)].slice(0, 5) });

const failed = results.filter((r) => !r.ok).length;
console.log(`\n  ${results.length - failed}/${results.length} passed\n`);
console.log("  Drove the real server over HTTP against a loopback Odoo mock. No live host was contacted.");
process.exit(failed ? 1 : 0);
