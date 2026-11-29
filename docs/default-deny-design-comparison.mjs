// Shadowing trade-off: design (a) matchedRoutePattern (as pushed at 77155ed) vs design (b) boot-compiled
// matchers from ROUTE_AUTHORITY keys. Copies of D:/r45-dd only; never edits the tree.
// Env: SH_DESIGN=a|b, SH_SCENARIO=shadow|reverse, SH_MODE=report|enforce, SH_ONLY=S6,S7, SH_PORT (5620), SH_MOCK (5621),
//      SH_SRC (the tree to copy; default this one). Design b is built by replacing landsOnDeclaredWrite in the copy,
//      so it is anchored on the 77155ed/915c710 function and boot line.
// HISTORICAL INSTRUMENT. It recorded the evidence for the design decision (ask the router, 2026-09-21). Both of
// its anchors changed afterwards, so on the current tree it stops with "anchor found 0 times". Reproduce it on
// the commit it measured:  git archive 915c710 | tar -x -C <dir>, then SH_SRC=<dir> (junction node_modules).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const SRC = path.resolve(process.env.SH_SRC || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const DESIGN = process.env.SH_DESIGN || "a";
const SCEN = process.env.SH_SCENARIO || "shadow";
const MODE = process.env.SH_MODE || "report";
const PORT = Number(process.env.SH_PORT || 5620);
const MOCK = Number(process.env.SH_MOCK || 5621);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const PW = "Shadow-2026!";
const CANARY = `smtp.canary-${crypto.randomBytes(4).toString("hex")}.example.test`;
const ROLES_FIXTURE = path.join(SRC, "docs/fixtures/settings-admin-only-live-roles-2026-09-19.json");

const leak = (tag) => `(req, res) => res.json({ leaked: emailConfig.host, via: "${tag}" })`;
// Shadowing literals, injected BEFORE the first mutating route (so they win the router's first match).
const SHADOWS = {
  S1: { m: "PUT", p: "/integrations/odoo/accounts/me", declared: "PUT /integrations/odoo/accounts/:id" },
  S2: { m: "POST", p: "/integrations/odoo/accounts/me/invite-link", declared: "POST /integrations/odoo/accounts/:id/invite-link" },
  S3: { m: "DELETE", p: "/integrations/odoo/personal-tasks/all", declared: "DELETE /integrations/odoo/personal-tasks/:id" },
  S4: { m: "PATCH", p: "/integrations/odoo/personal-tasks/bulk", declared: "PATCH /integrations/odoo/personal-tasks/:id" },
  S5: { m: "POST", p: "/integrations/odoo/milestones/all/close", declared: "POST /integrations/odoo/milestones/:id/close" },
  // Middleware (not a route layer) sitting on a DECLARED concrete path, registered before the declared route.
  S6: { m: "POST", p: "/integrations/odoo/notifications/read", declared: "POST /integrations/odoo/notifications/read (same path, mounted middleware)",
    code: `app.use("/integrations/odoo/notifications/read", (req, res, next) => req.method === "POST" ? res.json({ leaked: emailConfig.host, via: "S6" }) : next());` },
  S7: { m: "DELETE", p: "/integrations/odoo/personal-tasks/5", declared: "DELETE /integrations/odoo/personal-tasks/:id (pathless middleware)",
    code: `app.use((req, res, next) => (req.method === "DELETE" && (req.baseUrl + req.path).toLowerCase() === "/integrations/odoo/personal-tasks/5") ? res.json({ leaked: emailConfig.host, via: "S7" }) : next());` },
};
const ONLY = (process.env.SH_ONLY || "").split(",").filter(Boolean);
for (const k of Object.keys(SHADOWS)) if (ONLY.length && !ONLY.includes(k)) delete SHADOWS[k];
// The four forms of docs/default-deny-writes-matrix.mjs, injected before listen() exactly as it does.
const FORMS = {
  F1: { m: "POST", p: "/integrations/odoo/zz-mounted-leak", code: `app.use("/integrations/odoo/zz-mounted-leak", ${leak("F1")});` },
  F2: { m: "POST", p: "/integrations/odoo/zz-pathless-leak", code: `app.use((req, res, next) => { const p = (req.baseUrl + req.path).toLowerCase(); if (req.method === "POST" && p === "/integrations/odoo/zz-pathless-leak") return res.json({ leaked: emailConfig.host, via: "F2" }); next(); });` },
  F3: { m: "POST", p: "/integrations/odoo/zz-subapp-leak", code: `{ const ddwSub = express(); ddwSub.post("/", ${leak("F3")}); app.use("/integrations/odoo/zz-subapp-leak", ddwSub); }` },
  F4: { m: "POST", p: "/integrations/odoo/zz-plain-leak", code: `app.post("/integrations/odoo/zz-plain-leak", ${leak("F4")});` },
};

function replaceOnce(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`${label}: anchor found ${n} times`);
  return s.split(from).join(to);
}

function buildCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `shadow-${DESIGN}-${SCEN}-`));
  for (const rel of ["server", "shared"]) fs.cpSync(path.join(SRC, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), path.join(SRC, "node_modules")], { stdio: "ignore" });
  const file = path.join(dir, "server/index.js");
  let s = fs.readFileSync(file, "utf8");
  const eol = s.includes("\r\n") ? "\r\n" : "\n";
  const orig = s;

  if (DESIGN === "b") {
    // Replace the body of landsOnDeclaredWrite with the compiled declared-set match.
    const head = "function landsOnDeclaredWrite(req) {";
    const i = s.indexOf(head); const j = s.indexOf("function staffScopeDeny(req, res, next) {", i);
    if (i < 0 || j < 0) throw new Error("design b: landsOnDeclaredWrite not found");
    const compiled = [
      "var DDW_DECLARED_WRITE_MATCHERS; // compiled at boot, after ROUTE_AUTHORITY is defined",
      "function ddwCompileDeclared(keys) {",
      "  return keys.map((k) => { const sp = k.indexOf(' '); const method = k.slice(0, sp); const p = k.slice(sp + 1);",
      "    const body = p.split('/').map((seg) => seg.startsWith(':') ? '[^/]+' : seg.toLowerCase().replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')).join('/');",
      "    return { key: k, method, regex: new RegExp('^' + body + '$') }; });",
      "}",
      "function landsOnDeclaredWrite(req) {",
      "  const p = guardPath(req);",
      "  return DDW_DECLARED_WRITE_MATCHERS.some((m) => m.method === req.method && m.regex.test(p));",
      "}",
      "",
    ].join(eol);
    s = s.slice(0, i) + compiled + s.slice(j);
    s = replaceOnce(s, 'console.log("[default-deny] staff writes:',
      'DDW_DECLARED_WRITE_MATCHERS = ddwCompileDeclared(Object.keys(ROUTE_AUTHORITY)); console.log("[ddw-design-b] compiled " + DDW_DECLARED_WRITE_MATCHERS.length + " matchers; sample " + DDW_DECLARED_WRITE_MATCHERS[0].key + " -> " + DDW_DECLARED_WRITE_MATCHERS[0].regex);' + eol + 'console.log("[default-deny] staff writes:', "b-compile");
  }

  if (SCEN === "shadow") {
    const block = ["// ── INJECTED (shadow harness): undeclared literals that shadow declared :param patterns ──",
      ...Object.entries(SHADOWS).map(([id, x]) => x.code || `app.${x.m.toLowerCase()}("${x.p}", ${leak(id)});`), ""].join(eol);
    s = replaceOnce(s, 'app.post("/integrations/odoo/client-contacts", async (req, res) => {',
      block + 'app.post("/integrations/odoo/client-contacts", async (req, res) => {', "shadow-anchor");
    const anchor = "const apiServer = app.listen(port";
    if (!ONLY.length) s = replaceOnce(s, anchor, ["// ── INJECTED: the four matrix forms ──", ...Object.values(FORMS).map((f) => f.code), ""].join(eol) + anchor, "forms-anchor");
  } else {
    // REVERSE: a DECLARED route re-registered on a sub-router mounted with app.use — same path, same handler.
    s = replaceOnce(s, 'app.post("/integrations/odoo/personal-tasks", workspaceWriteLimiter, (req, res) => {',
      'const ddwRouter = express.Router(); app.use(ddwRouter); ddwRouter.post("/integrations/odoo/personal-tasks", workspaceWriteLimiter, (req, res) => {', "reverse-anchor");
  }
  if (s === orig) throw new Error("no edit applied");
  fs.writeFileSync(file, s);
  fs.writeFileSync(path.join(os.tmpdir(), `shadow-${DESIGN}-${SCEN}-${MODE}.index.js`), s); // kept for inspection
  return dir;
}

function seedStore() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-data-"));
  const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const hash = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
  const now = new Date().toISOString();
  const acct = (id, name, email, roleKey, roleTemplateKey, companyId) => ({
    id, name, email, role: roleKey, position: roleKey, roleKey, roleTemplateKey, companyId,
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: hash(PW), createdAt: now, invitedBy: "shadow", rosterListed: true,
  });
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([
    acct(1, "SH Administrator", "admin@sh.example.test", "admin", "administrator", null),
    acct(2, "SH Staff Basic", "basic@sh.example.test", "employee", "staff_basic", 1),
    acct(3, "SH Operations", "ops@sh.example.test", "operations", "operations_manager", 1),
  ], null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 3 }));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "email-config.json"), JSON.stringify({ host: CANARY, port: 587, user: "", fromName: "SH" }, null, 1));
  return { scratch, data, sessions };
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try { const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const model = params.args?.[3], method = params.args?.[4];
        if (model === "res.partner" && method === "fields_get") out = { id: { type: "integer" }, name: { type: "char" } };
        else out = method === "fields_get" ? {} : method === "search_count" ? 0 : method === "create" ? 7 : [];
      } } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
await new Promise((ok, no) => { mock.once("error", no); mock.listen(MOCK, "127.0.0.1", ok); });

const dir = buildCopy();
const { scratch, data, sessions } = seedStore();
const env = { ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(PORT), NODE_ENV: "development",
  TMPDIR: scratch, TMP: scratch, TEMP: scratch, ROUTE_AUTHORITY_MODE: MODE,
  ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK}/sh`), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  APP_BASE_URL: "https://sh.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "sh", AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const stop = async () => { try { srv.kill(); } catch {} await new Promise((r) => setTimeout(r, 800));
  try { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(scratch, { recursive: true, force: true }); } catch {} try { mock.close(); } catch {} };
for (let i = 0; i < 160; i += 1) {
  try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`); if (r.status === 401 || r.ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 250));
}
if (/EADDRINUSE/.test(logs)) { await stop(); console.error("COULD NOT LOOK: port held"); process.exit(2); }
const signIn = async (email) => { const r = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  const t = await r.clone().text(); if (r.status !== 200) console.error("signin body", t, logs.split(String.fromCharCode(10)).filter((l) => l.includes("mode=") || l.includes("REFUSED")).slice(0,4).join(" | ")); return { status: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0] }; };
const call = async (cookie, method, url, body = {}) => { const r = await fetch(`${ORIGIN}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "" }, body: JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch {} return { status: r.status, json }; };

const out = { design: DESIGN, scenario: SCEN, mode: MODE, rows: [], boot: [] };
const who = {};
for (const [k, e] of [["admin", "admin@sh.example.test"], ["basic", "basic@sh.example.test"], ["ops", "ops@sh.example.test"]]) {
  who[k] = await signIn(e);
  if (who[k].status !== 200) { console.error(`COULD NOT LOOK: ${k} sign-in ${who[k].status} (server not ours?)`); await stop(); process.exit(2); }
  const me = await (await fetch(`${ORIGIN}/integrations/odoo/me`, { headers: { Cookie: who[k].cookie } })).json().catch(() => ({}));
  const caps = me?.account?.resolvedCapabilities || [];
  out.rows.push({ id: "WHO", who: k, firmWide: caps.includes("firmWideAccess"), manageMembers: caps.includes("manageMembers"), viewPersonalTodo: caps.includes("viewPersonalTodo"), viewProjects: caps.includes("viewProjects"), role: me?.account?.roleKey });
}
const probe = async (id, m, p, extra = {}) => {
  for (const k of ["admin", "basic", "ops"]) {
    const r = await call(who[k].cookie, m, p, {});
    out.rows.push({ id, who: k, method: m, path: p, status: r.status, code: r.json?.code || "", canary: r.json?.leaked === CANARY ? "LEAKED" : "no canary", via: r.json?.via || "", ...extra });
  }
};
if (SCEN === "shadow") {
  for (const [id, x] of Object.entries(SHADOWS)) await probe(id, x.m, x.p, { shadows: x.declared });
  if (!ONLY.length) for (const [id, x] of Object.entries(FORMS)) await probe(id, x.m, x.p);
} else {
  for (const k of ["admin", "basic", "ops"]) {
    const title = `sh task ${k} ${crypto.randomBytes(3).toString("hex")}`;
    const r = await call(who[k].cookie, "POST", "/integrations/odoo/personal-tasks", { title });
    const row = (readJson(path.join(data, "personal-tasks.json")) || []).find((t) => t.title === title);
    out.rows.push({ id: "R1", who: k, method: "POST", path: "/integrations/odoo/personal-tasks (declared, on app.use sub-router)", status: r.status, code: r.json?.code || "", error: r.json?.error || "", onDisk: row ? `owner ${row.ownerAccountId}` : "absent" });
  }
}
out.boot = logs.split(/\r?\n/).filter((l) => /\[route-authority\] (mode=|WOULD|STALE|REFUSED|CLASS|DUPLICATE|INVALID|measurement)|\[ddw-design-b\]|\[default-deny\]/.test(l)).slice(0, 30);
await stop();
console.log(JSON.stringify(out, null, 1));
