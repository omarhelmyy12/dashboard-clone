// R-8d R-1/R-2 — verification of the client-company picker ON THE RENDERED DOM.
//
// The brief is explicit that a prop being passed is not evidence, for the same reason a CSS rule
// existing was not evidence in R-2 of the previous round. So this boots the real server against a mock
// Odoo seeded with a colliding pair AND a company count that exceeds the page bound, serves the real
// built bundle, and the operator/browser then reads the actual `<option disabled>` attributes.
//
// It is a FIXTURE, not an assertion harness: it prepares a state that cannot occur on the demo server
// (there are zero duplicate companies there, and creating one would manufacture the corruption the gate
// exists to prevent). What it prints is the wire payload; what proves the render is the DOM read that
// follows, done in the browser against this server.
//
// Run: node docs/picker-dom-fixture.mjs      then open the printed URL and sign in with the printed
// credentials, open Org & Teams -> edit a member -> set role Client.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-picker-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-picker-sessions");
const MOCK_PORT = 5141, API_PORT = 5140, PW = "TestPass123!";

// 520 companies so the 500-row page bound is exceeded => truncated:true, plus one colliding pair.
const partners = [];
for (let i = 1; i <= 518; i++) partners.push({ id: 1000 + i, name: `Company ${String(i).padStart(3, "0")}`, is_company: true });
// Named to sort INSIDE the 500-row page. With `order: name asc` a "Duplicate…" pair landed at
// positions 519/520 and was cut off by the very truncation this fixture also demonstrates — the two
// conditions have to coexist for one screen to show both.
partners.push({ id: 900, name: "AAA Twin Holdings", is_company: true });
partners.push({ id: 901, name: "AAA Twin Holdings", is_company: true });

// INSTRUMENT DEFECT #11, AVOIDED: the server queries hr.employee and res.users with
// [["active","=",true]]. A fixture row without `active: true` is filtered out before the view sees it,
// and the Organization tree renders "0 people" — which reads as a broken feature rather than a broken
// fixture. It cost a round once already; the rows below carry the flag explicitly.
const employees = [
  { id: 1, name: "Fixture Admin", work_email: "admin@fixture.test", user_id: [1, "Fixture Admin"], active: true,
    job_title: "Admin", department_id: [1, "Administration"], company_id: [1, "Fixture Co"], parent_id: false },
  { id: 2, name: "Client Member", work_email: "member@fixture.test", user_id: [2, "Client Member"], active: true,
    job_title: "Client", department_id: [1, "Administration"], company_id: [1, "Fixture Co"], parent_id: [1, "Fixture Admin"] },
];
const users = [
  { id: 1, name: "Fixture Admin", login: "admin@fixture.test", share: false, active: true, partner_id: [11, "Fixture Admin"] },
  { id: 2, name: "Client Member", login: "member@fixture.test", share: false, active: true, partner_id: [12, "Client Member"] },
];
const departments = [{ id: 1, name: "Administration", parent_id: false, manager_id: false, company_id: [1, "Fixture Co"] }];
const companiesOdoo = [{ id: 1, name: "Fixture Co" }];

const MODELS = { "res.partner": () => partners, "res.users": () => users, "res.company": () => companiesOdoo,
  "hr.department": () => departments, "hr.employee": () => employees,
  "project.project": () => [], "project.task": () => [], "crm.lead": () => [], "account.move": () => [],
  "crm.stage": () => [], "crm.tag": () => [], "mail.message": () => [],
  "project.task.type": () => [], "ir.attachment": () => [], "project.milestone": () => [] };
const FIELDS = { "res.partner": ["id", "name", "is_company"],
  "hr.employee": ["id", "name", "work_email", "user_id", "active", "job_title", "department_id", "company_id", "parent_id"],
  "res.users": ["id", "name", "login", "share", "active", "partner_id"],
  "hr.department": ["id", "name", "parent_id", "manager_id", "company_id"],
  "res.company": ["id", "name"] };
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows
  : rows.filter((r) => d.every((c) => {
      if (!Array.isArray(c)) return true;
      const v = r[c[0]]; const scalar = Array.isArray(v) ? v[0] : v;
      if (c[1] === "!=") return String(scalar) !== String(c[2]);
      return String(scalar) === String(c[2]);
    })));
const pick = (rows, f) => rows.map((r) => { const o = { id: r.id }; for (const k of f || []) if (k !== "id") o[k] = r[k] ?? false; return o; });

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
        if (method === "fields_get") out = Object.fromEntries((FIELDS[model] || ["id"]).map((f) => [f, { type: "char", string: f }]));
        else if (method === "search_read") {
          // The mock must honour `order` before `limit`, or the page it returns is not the page the
          // server asked for. Ignoring it put the colliding pair outside the 500-row window while the
          // fixture claimed to be demonstrating them — the mock quietly answering a different question.
          let rows = applyDomain(all, args[0]);
          if (kwargs.order) {
            const [field, dir] = String(kwargs.order).split(/\s+/);
            rows = rows.slice().sort((x, y) => String(x[field] ?? "").localeCompare(String(y[field] ?? "")));
            if ((dir || "asc").toLowerCase() === "desc") rows.reverse();
          }
          out = pick(kwargs.limit ? rows.slice(0, kwargs.limit) : rows, args[1] || kwargs.fields);
        }
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const admin = { id: 1, name: "Fixture Admin", email: "admin@fixture.test", role: "admin", roleKey: "admin",
  allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW),
  createdAt: "2026-01-01T00:00:00.000Z", invitedBy: "r8d" };
const member = { id: 2, name: "Client Member", email: "member@fixture.test", role: "Client", roleKey: "client",
  allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW),
  createdAt: "2026-01-01T00:00:00.000Z", invitedBy: "r8d" };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([admin, member], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "", SESSION_SECRET: "fixture-secret-at-least-16-chars",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "fixture", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

// THE UI SERVER. The API runs in DEVELOPMENT mode on purpose: `secure: isProd || COOKIE_SECURE` means
// production forces a Secure session cookie, which a browser drops over plain http on loopback — the
// session then silently fails and every request 401s while sign-in reports 200. So the API stays in dev
// (plain cookie) and this tiny server supplies what production mode would have: the built dist/, with
// API paths proxied through. Cookies are port-agnostic, so the session set via the proxy is sent back.
const UI_PORT = 5142;
const API_PREFIXES = /^\/(api\/|auth\/|dashboard|integrations|insights|nexora-ai|emails|health)/;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".json": "application/json" };
const ui = http.createServer((req, res) => {
  if (API_PREFIXES.test(req.url)) {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const p = http.request({ host: "127.0.0.1", port: API_PORT, path: req.url, method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${API_PORT}` } }, (pr) => {
        res.writeHead(pr.statusCode, pr.headers);
        pr.pipe(res);
      });
      p.on("error", () => { res.writeHead(502).end("proxy error"); });
      if (body.length) p.write(body);
      p.end();
    });
    return;
  }
  let rel = decodeURIComponent(req.url.split("?")[0]);
  let file = path.join(APP, "dist", rel);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(APP, "dist", "index.html");
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => ui.listen(UI_PORT, "127.0.0.1", r));

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
for (let i = 0; i < 80; i++) { try { const r = await fetch(`http://127.0.0.1:${API_PORT}/integrations/odoo/me`); if (r.status === 401 || r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }

const r = await fetch(`http://127.0.0.1:${API_PORT}/integrations/odoo/signin`, { method: "POST",
  headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password: PW }) });
const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
const j = await (await fetch(`http://127.0.0.1:${API_PORT}/integrations/odoo/client-companies`, { headers: { Cookie: cookie } })).json();

console.log("=== WIRE PAYLOAD ===");
console.log(`  total=${j.total}  shown=${j.shown}  truncated=${j.truncated}  limit=${j.limit}`);
for (const c of (j.companies || []).filter((x) => x.selectable === false)) console.log("  " + JSON.stringify(c).slice(0, 150));
console.log("");
console.log("=== FIXTURE READY — verify the DOM, not this output ===");
console.log(`  URL      : http://127.0.0.1:${UI_PORT}/   (dist served here; API proxied to ${API_PORT})`);
console.log(`  sign in  : ${admin.email} / ${PW}`);
console.log("  then     : Org & Teams -> edit 'Client Member' -> the Client company picker");
console.log("  expect   : the two 'Duplicate Holdings' options DISABLED with a conflict suffix,");
console.log("             a conflict note, and a truncation note reading 520 total / 500 shown.");
console.log("");
console.log("  Ctrl-C to stop.");
process.on("SIGINT", () => { srv.kill(); mock.close(); ui.close(); process.exit(0); });
