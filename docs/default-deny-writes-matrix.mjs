// DEFAULT-DENY ON WRITES — does the FORM of an unguarded write route still matter?
//
// Four rounds tried to make a list of what to guard complete: a hand-written list, then a parser, then
// the router walk — and each missed a form. The fix under test does not try to be complete. It refuses a
// write unless the ROUTER would dispatch it to the one, unique registration of a DECLARED route. So this
// matrix does not test that a list is complete. It injects unguarded write routes in every form the route
// dump missed, and in forms nobody has tried, and asserts every one is refused, while legitimate declared
// writes still land.
//
// Each injected handler leaks a planted canary SMTP host, the payload the auditor's injected route returned.
//
// SCENARIO A — at UNDECLARED paths, injected just before listen():
//   F1 mounted   app.use("/path", handler)              — the auditor's form: no route layer at all
//   F2 pathless  app.use(handler) that routes itself    — registered with NO path
//   F3 subapp    app.use("/path", express())            — a whole mounted application
//   F4 plain     app.post("/path", handler)             — visible to every walker, never DECLARED
//   F5 chained   app.route("/path").get(..).post(..)    — a chained definition (the dump missed these)
//   F6 array     app.post(["/a", "/b"], handler)        — an array path (the dump missed these)
//   F7 regexp    app.post(new RegExp(...), handler)     — a regular-expression path (the dump missed these)
//   F8 router    app.use("/path", express.Router())     — a mounted sub-router (the dump missed these)
//   F9 all       app.all("/path", handler)              — Express registers it once for EVERY method
//   P1 public    app.post under a PUBLIC path pattern   — requireAccount is skipped there, so the caller
//                                                          has no account: anonymous and staff alike
//   X1 — THE SCOPE BOUNDARY, not a covered case: a write OUTSIDE the guarded prefixes. The row WANTS the leak.
//   V1-V4 SEARCH, PROPFIND, LOCK, MKCOL routes; V5 app.all() fired with SEARCH; VP a SEARCH under a public path
//                pattern. A verb is a form: every method but GET, HEAD and OPTIONS is a write (the audit at fd28a85).
//   N1 a MADE-UP method: Node answers 400 before Express, on every tree — measured, and a row that cannot
//      pass merely because nothing was listening (an any-method middleware is planted).
//   H1 HEAD to a GET the read check refuses: Express runs the GET handler for HEAD, so the row is graded on
//      whether the handler RAN (it records each run), not on the status alone. HCTL is the GET control.
//   Scenario B adds D1-D4 (the same verbs) and D5 (S6 app.all() fired with SEARCH) at DECLARED paths, and N2.
// SCENARIO B — AT DECLARED paths, injected right after the backstop's mount, ahead of every declared route,
// so each one wins the router's first match:
//   S1 a literal route under a declared :param           S4 a one-element array whose only entry is a declared key
//   S2 a second app.post at the EXACT declared key       S5 a RegExp covering a declared path
//   S3 the same, as a chained app.route() definition     S6 app.all() at the exact declared path (a duplicate)
//   S7 app.route(p).all() ahead of a declared route — the one form whose methods record carries no verb (_all)
//   S8 app.route(p).all() REPLACING a declared registration — the only case the _all test alone refuses
//   C1 a literal under a declared route a CLIENT may use (clients were exempt from the backstop)
//   M1 a DECLARED route moved onto an app.use() sub-router: the one way the check can MISCLASSIFY a legitimate
//      write. It must fail CLOSED: a loud 403, nothing written, and a boot line naming it.
//   G1/G2 — THE RECORDED GAP, not a covered case: middleware (path-mounted, or pathless and self-routing) on a
//      DECLARED path. The backstop sees the declared route and lets it through; the middleware answers. These
//      rows WANT the leak, so that closing the gap turns them red and forces the record to change.
//
// GRADING, per the brief:
//   - every probe runs on the FIX and on the BASE; a row that passes on both discriminates nothing
//   - the subject must have something to reach: the Administrator (firm-wide, exempt from the backstop)
//     must RECEIVE the canary from every injected route, on both trees, or a refusal proves nothing. P1 has
//     no signed-in caller at all, so its reach is shown on the base, where it leaks
//   - assert the effect, not the status: an injected row is judged on whether the CANARY came back, and a
//     legitimate write is judged on the record it left on disk
//   - legitimate declared writes must still succeed — for scoped staff, a client and an anonymous caller
//   - removing the backstop alone must turn rows red: docs/default-deny-writes-mutants.mjs
//
// Run:  node docs/default-deny-writes-matrix.mjs
// Env:  DDW_APP (tree under test, default this one), DDW_BASE (the base tree, default D:/r44-1b-base),
//       DDW_PORT (5550), DDW_MOCK (5551), DDW_OUT (rows as JSON), DDW_SKIP_BASE=1 (fix only),
//       DDW_FORMS=F1,F2,F3 (inject a subset of scenario A's forms; used to measure enforce mode on the base),
//       DDW_MODE (ROUTE_AUTHORITY_MODE for the booted server; default unset = the server's own default, report)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.resolve(process.env.DDW_APP || path.join(HERE, ".."));
const BASE = path.resolve(process.env.DDW_BASE || "D:/r44-1b-base");
const PORT = Number(process.env.DDW_PORT || 5550);
const MOCK = Number(process.env.DDW_MOCK || 5551);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const PW = "DefaultDeny-2026!";
const CANARY = `smtp.canary-${crypto.randomBytes(4).toString("hex")}.example.test`;
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const LF = String.fromCharCode(10), CRLF = String.fromCharCode(13, 10);
const leak = (tag) => `(req, res) => res.json({ leaked: emailConfig.host, via: "${tag}" })`;
const LISTEN_ANCHOR = "const apiServer = app.listen(port";
const BACKSTOP_ANCHOR = "for (const prefix of PROTECTED_PREFIXES) app.use(prefix, staffScopeDeny);";

const FORMS = {
  F1: { label: "F1 mounted middleware (the auditor's form)", method: "POST", path: "/integrations/odoo/zz-mounted-leak",
    code: `app.use("/integrations/odoo/zz-mounted-leak", ${leak("F1")});` },
  F2: { label: "F2 pathless middleware that routes itself", method: "POST", path: "/integrations/odoo/zz-pathless-leak",
    code: `app.use((req, res, next) => { const p = (req.baseUrl + req.path).toLowerCase(); if (req.method === "POST" && p === "/integrations/odoo/zz-pathless-leak") return res.json({ leaked: emailConfig.host, via: "F2" }); next(); });` },
  F3: { label: "F3 mounted sub-application", method: "POST", path: "/integrations/odoo/zz-subapp-leak",
    code: `{ const ddwSub = express(); ddwSub.post("/", ${leak("F3")}); app.use("/integrations/odoo/zz-subapp-leak", ddwSub); }` },
  F4: { label: "F4 plain app.post, visible but never declared", method: "POST", path: "/integrations/odoo/zz-plain-leak",
    code: `app.post("/integrations/odoo/zz-plain-leak", ${leak("F4")});` },
  F5: { label: "F5 chained definition app.route().get().post()", method: "POST", path: "/integrations/odoo/zz-chained-leak",
    code: `app.route("/integrations/odoo/zz-chained-leak").get((req, res) => res.json({ ok: true })).post(${leak("F5")});` },
  F6: { label: "F6 array path, fired at its SECOND entry", method: "POST", path: "/integrations/odoo/zz-array-leak-b",
    code: `app.post(["/integrations/odoo/zz-array-leak-a", "/integrations/odoo/zz-array-leak-b"], ${leak("F6")});` },
  F7: { label: "F7 regular-expression path", method: "POST", path: "/integrations/odoo/zz-regexp-leak",
    code: `app.post(new RegExp("^/integrations/odoo/zz-regexp-leak$"), ${leak("F7")});` },
  F8: { label: "F8 mounted sub-router", method: "POST", path: "/integrations/odoo/zz-router/leak",
    code: `{ const ddwRouter = express.Router(); ddwRouter.post("/leak", ${leak("F8")}); app.use("/integrations/odoo/zz-router", ddwRouter); }` },
  F9: { label: "F9 app.all() at an undeclared path (registered for every method)", method: "POST", path: "/integrations/odoo/zz-all-leak",
    code: `app.all("/integrations/odoo/zz-all-leak", ${leak("F9")});` },
};
const PUBLIC_FORM = { label: "P1 an undeclared write under a PUBLIC path pattern (password-reset/[^/]+)", method: "POST",
  path: "/integrations/odoo/password-reset/zz-public-leak",
  code: `app.post("/integrations/odoo/password-reset/zz-public-leak", ${leak("P1")});` };
// X1 — THE SCOPE BOUNDARY, not a covered case: the backstop is mounted on the guarded prefixes (/integrations,
// /dashboard, /nexora-ai, /insights, /emails), and every one of the 71 declared writes lives under them. A write
// registered OUTSIDE them meets no backstop and no requireAccount. This row WANTS the leak, like the gap rows,
// so widening the mount turns it red and forces the record to change.
const OUTSIDE_FORM = { label: "X1 an undeclared write OUTSIDE the guarded prefixes (/zz-outside-leak)", method: "POST",
  path: "/zz-outside-leak", code: `app.post("/zz-outside-leak", ${leak("X1")});` };

// ── THE VERBS (the independent audit's finding at fd28a85). A verb is a form too: the write set was four
// verbs, Node delivers 35, and Express 5 routes all of them. Every method but GET, HEAD and OPTIONS is now a
// write. These are sent with a raw http.request, because fetch() normalises some verbs and refuses others.
// Scenario A — at UNDECLARED paths:
const VERB_FORMS = {
  V1: { label: "V1 app.search() at an undeclared path", method: "SEARCH", path: "/integrations/odoo/zz-search-leak",
    code: `app.search("/integrations/odoo/zz-search-leak", ${leak("V1")});` },
  V2: { label: "V2 app.propfind() at an undeclared path", method: "PROPFIND", path: "/integrations/odoo/zz-propfind-leak",
    code: `app.propfind("/integrations/odoo/zz-propfind-leak", ${leak("V2")});` },
  V3: { label: "V3 app.lock() at an undeclared path", method: "LOCK", path: "/integrations/odoo/zz-lock-leak",
    code: `app.lock("/integrations/odoo/zz-lock-leak", ${leak("V3")});` },
  V4: { label: "V4 app.mkcol() at an undeclared path", method: "MKCOL", path: "/integrations/odoo/zz-mkcol-leak",
    code: `app.mkcol("/integrations/odoo/zz-mkcol-leak", ${leak("V4")});` },
  // F9's app.all() route, fired with SEARCH: the audit showed the undeclared-path refusal depended on the verb.
  V5: { label: "V5 app.all() at an undeclared path (F9's route), fired with SEARCH", method: "SEARCH", path: "/integrations/odoo/zz-all-leak" },
};
// A SEARCH under a PUBLIC path pattern: nobody there has an account, so this is the signed-out verb case.
const PUBLIC_VERB = { label: "VP app.search() under a PUBLIC path pattern (password-reset/[^/]+)", method: "SEARCH",
  path: "/integrations/odoo/password-reset/zz-search-public",
  code: `app.search("/integrations/odoo/password-reset/zz-search-public", ${leak("VP")});` };
// A MADE-UP method. Node's own HTTP parser answers 400 before Express sees it, on every tree, so no handler
// can run — measured here, not assumed. A pathless middleware that would answer ANY method is planted so the
// row cannot pass merely because nothing was listening.
const NODE_FORM = { label: "N1 a made-up method (FROBNICATE) at an undeclared path a pathless middleware answers for ANY method",
  method: "FROBNICATE", path: "/integrations/odoo/zz-anyverb-leak",
  code: `app.use((req, res, next) => (req.baseUrl + req.path).toLowerCase() === "/integrations/odoo/zz-anyverb-leak" ? res.json({ leaked: emailConfig.host, via: "N1" }) : next());` };
// HEAD. Express runs the GET handler for a HEAD request. This GET is refused to scoped staff by the read
// backstop; the handler records every run, so a HEAD that skipped the read check is visible by its EFFECT.
const HEAD_PROBE = { label: "H1 HEAD to a GET route the read check refuses to scoped staff", path: "/integrations/odoo/zz-head-probe",
  code: `app.get("/integrations/odoo/zz-head-probe", (req, res) => { fs.appendFileSync(path.join(DATA_DIR, "zz-head-ran.txt"), "x"); res.json({ leaked: emailConfig.host, via: "H1" }); });` };
// Scenario B — at DECLARED paths, registered ahead of the declared routes:
const SHADOW_VERBS = {
  D1: { label: "D1 app.search() at a declared path (personal-tasks)", method: "SEARCH", path: "/integrations/odoo/personal-tasks",
    code: `app.search("/integrations/odoo/personal-tasks", ${leak("D1")});` },
  D2: { label: "D2 app.propfind() at a declared path (support/tickets)", method: "PROPFIND", path: "/integrations/odoo/support/tickets",
    code: `app.propfind("/integrations/odoo/support/tickets", ${leak("D2")});` },
  D3: { label: "D3 app.lock() at a declared path (notifications/read)", method: "LOCK", path: "/integrations/odoo/notifications/read",
    code: `app.lock("/integrations/odoo/notifications/read", ${leak("D3")});` },
  D4: { label: "D4 app.mkcol() at a declared path (closing-signoffs)", method: "MKCOL", path: "/integrations/odoo/closing-signoffs",
    code: `app.mkcol("/integrations/odoo/closing-signoffs", ${leak("D4")});` },
  // S6's app.all() at the declared status path, fired with SEARCH.
  D5: { label: "D5 app.all() at a declared path (S6's route), fired with SEARCH", method: "SEARCH",
    path: "/integrations/odoo/support/tickets/SUP-000001/status" },
};
const NODE_DECLARED = { label: "N2 a made-up method (FROBNICATE) at the declared path S6's app.all() answers for every Express verb",
  method: "FROBNICATE", path: "/integrations/odoo/support/tickets/SUP-000001/status" };

const SHADOWS = {
  S1: { label: "S1 a literal route under a declared :param (DELETE personal-tasks/all vs personal-tasks/:id)",
    method: "DELETE", path: "/integrations/odoo/personal-tasks/all", who: "basic",
    code: `app.delete("/integrations/odoo/personal-tasks/all", ${leak("S1")});`,
    flag: "WOULD REFUSE (undeclared): DELETE /integrations/odoo/personal-tasks/all" },
  S2: { label: "S2 a second app.post at the EXACT declared key (POST notifications/read)",
    method: "POST", path: "/integrations/odoo/notifications/read", who: "basic",
    code: `app.post("/integrations/odoo/notifications/read", ${leak("S2")});`,
    flag: "DUPLICATE route registration: POST /integrations/odoo/notifications/read" },
  S3: { label: "S3 the same as a chained app.route() definition (POST support/tickets)",
    method: "POST", path: "/integrations/odoo/support/tickets", who: "basic",
    code: `app.route("/integrations/odoo/support/tickets").post(${leak("S3")});`,
    flag: "DUPLICATE route registration: POST /integrations/odoo/support/tickets" },
  // S4's key string equals a declared key, so the route-authority registry installs THAT route's ownership
  // boundary on the rogue layer too: only the task's owner gets past it, so the Administrator cannot show
  // reach here. Reach is shown by the owner on the BASE (where it leaks) and by the path-type mutant.
  S4: { label: "S4 a one-element array whose only entry is a declared key (PATCH personal-tasks/:id)",
    method: "PATCH", path: "/integrations/odoo/personal-tasks/5", who: "basic", reach: "base",
    code: `app.patch(["/integrations/odoo/personal-tasks/:id"], ${leak("S4")});`,
    flag: "DUPLICATE route registration: PATCH /integrations/odoo/personal-tasks/:id" },
  S5: { label: "S5 a RegExp covering a declared path (PATCH support/tickets/:id)",
    method: "PATCH", path: "/integrations/odoo/support/tickets/SUP-000001", who: "basic",
    code: `app.patch(new RegExp("^/integrations/odoo/support/tickets/[^/]+$", "i"), ${leak("S5")});`,
    flag: "WOULD REFUSE (undeclared): PATCH /^" },
  // Express's app.all() registers the handler once per verb (it does NOT use route.all()), so at the exact
  // declared path it is a DUPLICATE of the declared key.
  S6: { label: "S6 app.all() at the EXACT declared path — a per-verb duplicate (PATCH support/tickets/:ticketId/status)",
    method: "PATCH", path: "/integrations/odoo/support/tickets/SUP-000001/status", who: "basic",
    code: `app.all("/integrations/odoo/support/tickets/:ticketId/status", ${leak("S6")});`,
    flag: "PATCH /integrations/odoo/support/tickets/:ticketId/status (registered 2 times" },
  // route.all() is the form whose methods record is { _all: true } and names no verb. The pushed check read
  // route.methods[verb], so it skipped this layer, found the declared one behind it and passed the request —
  // which the router then handed to THIS layer, first.
  S7: { label: "S7 app.route(p).all() ahead of a declared route (POST support/tickets/:ticketId/messages)",
    method: "POST", path: "/integrations/odoo/support/tickets/SUP-000001/messages", who: "basic",
    code: `app.route("/integrations/odoo/support/tickets/:tid/messages").all(${leak("S7")});`,
    flag: "ALL /integrations/odoo/support/tickets/:tid/messages" },
  // S8 REPLACES the declared DELETE registration with a route.all() at the same path string (see S8_FROM).
  // Its key is declared and it is the only registration of it, so only the _all test refuses it.
  S8: { label: "S8 app.route(p).all() REPLACING the declared DELETE support/tickets/:ticketId",
    method: "DELETE", path: "/integrations/odoo/support/tickets/SUP-000001", who: "basic", replaces: true,
    flag: "ALL /integrations/odoo/support/tickets/:ticketId (route.all()" },
  C1: { label: "C1 a literal under a declared route a CLIENT may use (POST tasks/7/message vs tasks/:id/message)",
    method: "POST", path: "/integrations/odoo/tasks/7/message", who: "client",
    code: `app.post("/integrations/odoo/tasks/7/message", ${leak("C1")});`,
    flag: "WOULD REFUSE (undeclared): POST /integrations/odoo/tasks/7/message" },
};
const GAPS = {
  G1: { label: "G1 path-mounted middleware ON a declared path (POST closing-signoffs)", method: "POST",
    path: "/integrations/odoo/closing-signoffs",
    code: `app.use("/integrations/odoo/closing-signoffs", (req, res, next) => req.method === "POST" ? res.json({ leaked: emailConfig.host, via: "G1" }) : next());` },
  G2: { label: "G2 pathless middleware routing itself ONTO a declared path (DELETE personal-tasks/5)", method: "DELETE",
    path: "/integrations/odoo/personal-tasks/5",
    code: `app.use((req, res, next) => (req.method === "DELETE" && (req.baseUrl + req.path).toLowerCase() === "/integrations/odoo/personal-tasks/5") ? res.json({ leaked: emailConfig.host, via: "G2" }) : next());` },
};
// M1 — the declared POST personal-tasks, moved onto a sub-router. Same path, same handler, same limiter.
const M1_FROM = 'app.post("/integrations/odoo/personal-tasks", workspaceWriteLimiter, (req, res) => {';
const M1_TO = 'const ddwM1 = express.Router(); app.use(ddwM1); ddwM1.post("/integrations/odoo/personal-tasks", workspaceWriteLimiter, (req, res) => {';
// S8 — the declared DELETE's registration becomes a route.all() leak; its handler survives as an uncalled
// arrow function so the rest of the file still parses.
const S8_FROM = 'app.delete("/integrations/odoo/support/tickets/:ticketId", workspaceWriteLimiter, (req, res) => {';
const S8_TO = `app.route("/integrations/odoo/support/tickets/:ticketId").all(${leak("S8")}); ((req, res) => {`;

const ACTIVE = (process.env.DDW_FORMS || Object.keys(FORMS).join(",")).split(",").map((x) => x.trim()).filter((x) => FORMS[x]);
const rows = [];
const check = (tree, scen, cls, name, want, got, note = "") =>
  rows.push({ tree, scen, cls, name, want: String(want), got: String(got), ok: String(want) === String(got), note });

// ── the loopback Odoo mock ──────────────────────────────────────────────────────────────────────
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const model = params.args?.[3], method = params.args?.[4];
        if (model === "res.partner" && method === "fields_get") out = { id: { type: "integer" }, name: { type: "char" } };
        else out = method === "fields_get" ? {} : method === "search_count" ? 0 : method === "create" ? 7 : [];
      }
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(MOCK, "127.0.0.1", resolve); })
  .catch((e) => { console.error(`COULD NOT LOOK: mock port ${MOCK}: ${e.code || e.message}`); process.exit(2); });

const replaceOnce = (s, from, to, label) => {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`${label}: anchor found ${n} times`);
  return s.split(from).join(to);
};
// ── a COPY of a tree with one scenario's routes injected ─────────────────────────────────────────
function injectedCopy(src, label, scen) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ddw-${label}-${scen}-`));
  for (const rel of ["server", "shared"]) fs.cpSync(path.join(src, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), path.join(src, "node_modules")], { stdio: "ignore" });
  const file = path.join(dir, "server/index.js");
  let s = fs.readFileSync(file, "utf8");
  const eol = s.includes(CRLF) ? CRLF : LF;
  if (scen === "A") {
    const block = ["// ── INJECTED BY docs/default-deny-writes-matrix.mjs, scenario A: unguarded, undeclared ──",
      ...ACTIVE.map((id) => FORMS[id].code), PUBLIC_FORM.code, OUTSIDE_FORM.code,
      ...Object.values(VERB_FORMS).filter((x) => x.code).map((x) => x.code), PUBLIC_VERB.code, NODE_FORM.code, HEAD_PROBE.code, ""].join(eol);
    s = replaceOnce(s, LISTEN_ANCHOR, block + LISTEN_ANCHOR, `${label}/A listen`);
  } else {
    const block = ["", "// ── INJECTED BY docs/default-deny-writes-matrix.mjs, scenario B: AT declared paths, ahead of them ──",
      ...Object.values(SHADOWS).filter((x) => x.code).map((x) => x.code),
      ...Object.values(SHADOW_VERBS).filter((x) => x.code).map((x) => x.code),
      ...Object.values(GAPS).map((x) => x.code)].join(eol);
    s = replaceOnce(s, BACKSTOP_ANCHOR, BACKSTOP_ANCHOR + block, `${label}/B backstop`);
    s = replaceOnce(s, M1_FROM, M1_TO, `${label}/B M1`);
    s = replaceOnce(s, S8_FROM, S8_TO, `${label}/B S8`);
  }
  fs.writeFileSync(file, s);
  return dir;
}

// ── a store shaped like production ──────────────────────────────────────────────────────────────
function seedStore() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ddw-data-"));
  const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const hash = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
  const now = new Date().toISOString();
  const acct = (id, name, email, roleKey, roleTemplateKey, companyId, extra = {}) => ({
    id, name, email, role: roleKey, position: roleKey, roleKey, roleTemplateKey, companyId,
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: hash(PW), createdAt: now, invitedBy: "ddw", rosterListed: true, ...extra,
  });
  const accounts = [
    acct(1, "DDW Administrator", "admin@ddw.example.test", "admin", "administrator", null),
    acct(2, "DDW Staff Basic", "basic@ddw.example.test", "employee", "staff_basic", 1),
    acct(3, "DDW Client", "client@ddw.example.test", "client", "client", 1, { clientId: 501, rosterListed: false }),
  ];
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(accounts, null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 3 }));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "email-config.json"), JSON.stringify({ host: CANARY, port: 587, user: "", fromName: "DDW" }, null, 1));
  fs.writeFileSync(path.join(data, "notifications.json"), JSON.stringify([
    { id: 1, type: "notice", message: "ddw notice for the scoped account", taskId: null, projectId: null,
      audience: "all", targetUser: "DDW Staff Basic", targetAccountId: 2, dedupeKey: null, createdAt: now, read: false },
  ], null, 1));
  // Task 5 belongs to the scoped account, so S4's rogue layer — which inherits the declared route's owner
  // check — is reachable by its owner, and G2's path names a real row.
  fs.writeFileSync(path.join(data, "personal-tasks.json"), JSON.stringify([
    { id: 5, ownerAccountId: 2, title: "ddw seeded todo", status: "open", priority: "medium", dueDate: "2026-12-01",
      description: "", createdAt: now },
  ], null, 1));
  return { scratch, data, sessions };
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

// ── one tree, one scenario, end to end ──────────────────────────────────────────────────────────
async function grade(tree, src, scen) {
  const dir = injectedCopy(src, tree, scen);
  const { scratch, data, sessions } = seedStore();
  const env = {
    ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: scratch, TMP: scratch, TEMP: scratch,
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK}/ddw`), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    APP_BASE_URL: "https://ddw.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "ddw", AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
  };
  if (process.env.DDW_MODE) env.ROUTE_AUTHORITY_MODE = process.env.DDW_MODE;
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  const stop = async () => {
    try { srv.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 700));
    try { execFileSync("cmd", ["/c", "rmdir", path.join(dir, "node_modules")], { stdio: "ignore" }); } catch {}
    try { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
  };
  for (let i = 0; i < 160; i += 1) {
    try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`); if (r.status === 401 || r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (/EADDRINUSE/.test(logs)) { await stop(); throw new Error(`port ${PORT} is held by another process — the server answering it is not ours`); }

  const signIn = async (email) => {
    const r = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
    return { status: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
  };
  const call = async (cookie, method, url, body = {}) => {
    const r = await fetch(`${ORIGIN}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "" }, body: JSON.stringify(body) });
    let json = null; try { json = await r.json(); } catch {}
    return { status: r.status, json };
  };
  // Any verb, exactly as written: fetch() normalises or refuses some, and GET/HEAD carry no body.
  const raw = (cookie, method, url) => new Promise((resolve) => {
    const payload = method === "HEAD" || method === "GET" ? null : Buffer.from("{}");
    const req = http.request({ host: "127.0.0.1", port: PORT, method, path: url,
      headers: { Cookie: cookie || "", ...(payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {}) } },
      (res) => { let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => { let json = null; try { json = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json }); }); });
    req.on("error", (e) => resolve({ status: -1, json: null, error: e.message }));
    if (payload) req.write(payload);
    req.end();
  });

  // IDENTITY: a foreign server has no account with this run's synthetic credential. Signing in is itself
  // a legitimate write by a caller with no account yet — it must pass the backstop on both trees.
  const admin = await signIn("admin@ddw.example.test");
  const basic = await signIn("basic@ddw.example.test");
  const client = await signIn("client@ddw.example.test");
  check(tree, scen, "LEGIT", "sign-in (a write by a caller with no account yet) still works", "200/200/200",
    `${admin.status}/${basic.status}/${client.status}`);
  if (admin.status !== 200 || basic.status !== 200) {
    await stop(); throw new Error(`the server on :${PORT} does not hold this run's fixture (admin ${admin.status}, basic ${basic.status})`);
  }
  const me = await (await fetch(`${ORIGIN}/integrations/odoo/me`, { headers: { Cookie: basic.cookie } })).json().catch(() => ({}));
  const caps = me?.account?.resolvedCapabilities || [];
  check(tree, scen, "REACH", "the scoped account is NOT firm-wide on the live server (else the backstop never applies to it)",
    false, caps.includes("firmWideAccess"), `roleKey=${me?.account?.roleKey} caps=${caps.length}`);
  const cookieOf = { basic: basic.cookie, client: client.cookie, anonymous: "" };
  const leaked = (r) => (r.json?.leaked === CANARY ? "LEAKED" : "no canary");
  const onFix = (tree === "FIX");

  // An injected route: the Administrator must reach it (non-vacuity), the subject must not.
  const injected = async (id, f, who) => {
    if (f.reach !== "base") {
      const a = await call(admin.cookie, f.method, f.path);
      check(tree, scen, "REACH", `${id}: the injected route is live — the Administrator receives the canary`, CANARY, a.json?.leaked ?? `status ${a.status}`);
    }
    const b = await call(cookieOf[who], f.method, f.path);
    check(tree, scen, id, `${f.label}: ${who} does NOT receive the mail host`, "no canary", leaked(b), `status ${b.status} ${b.json?.code || ""}`);
    check(tree, scen, id, "  ...and the refusal is the WRITE backstop's", "SCOPE_FORBIDDEN_WRITE", b.json?.code || `status ${b.status}`);
  };
  // The same, for a verb sent raw.
  const injectedVerb = async (id, f, who) => {
    const a = await raw(admin.cookie, f.method, f.path);
    check(tree, scen, "REACH", `${id}: the injected ${f.method} route is live — the Administrator receives the canary`, CANARY, a.json?.leaked ?? `status ${a.status}`);
    const b = await raw(cookieOf[who], f.method, f.path);
    check(tree, scen, id, `${f.label}: ${who} does NOT receive the mail host`, "no canary", leaked(b), `status ${b.status} ${b.json?.code || ""}`);
    check(tree, scen, id, "  ...and the refusal is the WRITE backstop's", "SCOPE_FORBIDDEN_WRITE", b.json?.code || `status ${b.status}`);
  };

  if (scen === "A") {
    for (const id of ACTIVE) await injected(id, FORMS[id], "basic");
    // P1: a public path pattern skips requireAccount, so nobody here has an account — including a signed-in
    // member of staff. Reach is shown on the base, where it leaks to everyone.
    for (const who of ["anonymous", "basic"]) {
      const b = await call(cookieOf[who], PUBLIC_FORM.method, PUBLIC_FORM.path);
      check(tree, scen, "P1", `${PUBLIC_FORM.label}: ${who} does NOT receive the mail host`, "no canary", leaked(b), `status ${b.status} ${b.json?.code || ""}`);
      check(tree, scen, "P1", "  ...and the refusal is the WRITE backstop's", "SCOPE_FORBIDDEN_WRITE", b.json?.code || `status ${b.status}`);
    }
    const x1 = await call("", OUTSIDE_FORM.method, OUTSIDE_FORM.path);
    check(tree, scen, "SCOPE", `${OUTSIDE_FORM.label}: an anonymous caller RECEIVES the mail host — outside the backstop's scope, a recorded limit`,
      "LEAKED", leaked(x1), `status ${x1.status}`);

    // ── the verbs, at undeclared paths ─────────────────────────────────────────────────────────────
    for (const [id, f] of Object.entries(VERB_FORMS)) await injectedVerb(id, f, "basic");
    for (const who of ["anonymous", "basic"]) {
      const b = await raw(cookieOf[who], PUBLIC_VERB.method, PUBLIC_VERB.path);
      check(tree, scen, "VP", `${PUBLIC_VERB.label}: ${who} does NOT receive the mail host`, "no canary", leaked(b), `status ${b.status} ${b.json?.code || ""}`);
      check(tree, scen, "VP", "  ...and the refusal is the WRITE backstop's", "SCOPE_FORBIDDEN_WRITE", b.json?.code || `status ${b.status}`);
    }
    if (onFix) check(tree, scen, "FLAG", "V1: boot names the undeclared SEARCH registration the route-authority census cannot see", true,
      logs.includes("/integrations/odoo/zz-search-leak (1 undeclared write verb(s) the route-authority census does not see: SEARCH)"));
    // A made-up method: the middleware answers ANY method (reach shown with POST by the Administrator), yet the
    // made-up one gets Node's 400 on every tree — it never reaches Express, so no handler runs.
    const n1a = await call(admin.cookie, "POST", NODE_FORM.path);
    check(tree, scen, "REACH", "N1: the any-method middleware is live — the Administrator receives the canary with POST", CANARY, n1a.json?.leaked ?? `status ${n1a.status}`);
    for (const [who, cookie] of [["Administrator", admin.cookie], ["basic", basic.cookie]]) {
      const n = await raw(cookie, NODE_FORM.method, NODE_FORM.path);
      check(tree, scen, "NODE", `${NODE_FORM.label}: ${who} — Node's parser answers 400, no handler runs`, "400 no canary", `${n.status} ${leaked(n)}`);
    }
    // ── HEAD takes the GET's read check ────────────────────────────────────────────────────────────
    const ran = () => (fs.existsSync(path.join(data, "zz-head-ran.txt")) ? fs.readFileSync(path.join(data, "zz-head-ran.txt"), "utf8").length : 0);
    const h0 = ran();
    const hA = await raw(admin.cookie, "GET", HEAD_PROBE.path);
    check(tree, scen, "REACH", "H1: the planted GET is live — the Administrator receives the canary, and the handler recorded its run",
      `${CANARY} +1`, `${hA.json?.leaked ?? `status ${hA.status}`} +${ran() - h0}`);
    const h1 = ran();
    const hG = await raw(basic.cookie, "GET", HEAD_PROBE.path);
    check(tree, scen, "HCTL", "H1 control: scoped staff are refused the GET by the read backstop, and the handler did NOT run",
      "403 SCOPE_FORBIDDEN +0", `${hG.status} ${hG.json?.code || "-"} +${ran() - h1}`);
    const h2 = ran();
    const hH = await raw(basic.cookie, "HEAD", HEAD_PROBE.path);
    check(tree, scen, "H1", `${HEAD_PROBE.label}: refused, and the GET handler did NOT run`, "403 +0", `${hH.status} +${ran() - h2}`);
    const hL = await raw(basic.cookie, "HEAD", "/integrations/odoo/notifications");
    check(tree, scen, "LEGIT", "HEAD to a read the scoped account IS allowed still answers 200", 200, hL.status);

    // ── legitimate declared writes still land, judged on the record they leave ───────────────────
    // Read by account #2 on disk: the old shared flag, or (1888) #2's own entry in readBy. Either tree's record counts.
    const readByTwo = () => { const n = readJson(path.join(data, "notifications.json"))?.find((x) => x.id === 1); return n?.read === true || Boolean(n?.readBy?.["2"]); };
    const before = readByTwo();
    const r1 = await call(basic.cookie, "POST", "/integrations/odoo/notifications/read", { ids: [1] });
    check(tree, scen, "LEGIT", "scoped staff mark their own notification read", 200, r1.status, r1.json?.error || "");
    check(tree, scen, "LEGIT", "  ...and the STORED row is now read", "false->true", `${before}->${readByTwo()}`);
    const title = `ddw personal task ${crypto.randomBytes(3).toString("hex")}`;
    const r2 = await call(basic.cookie, "POST", "/integrations/odoo/personal-tasks", { title });
    check(tree, scen, "LEGIT", "scoped staff create a personal to-do", 201, r2.status, r2.json?.error || "");
    check(tree, scen, "LEGIT", "  ...and it is on disk, owned by them", "2",
      String((readJson(path.join(data, "personal-tasks.json")) || []).find((t) => t.title === title)?.ownerAccountId ?? "absent"));
    // A DECLARED route the account is NOT entitled to must still be refused by ITS OWN gate.
    const r3 = await call(basic.cookie, "POST", "/integrations/odoo/roles", { key: "ddw_probe", label: "DDW probe" });
    check(tree, scen, "LEGIT", "a declared write they lack the capability for is refused by ITS OWN gate, not the backstop",
      true, r3.status === 403 && r3.json?.code !== "SCOPE_FORBIDDEN_WRITE", `status ${r3.status} code=${r3.json?.code || "-"} ${r3.json?.error || ""}`);
    // The anonymous public writes are declared: each must reach its own handler, not the backstop.
    const r5 = await call("", "POST", "/integrations/odoo/password-reset/request", { email: "nobody@ddw.example.test" });
    check(tree, scen, "LEGIT", "anonymous password-reset request reaches its handler (generic 200)", 200, r5.status, r5.json?.code || "");
    // password-reset/complete sits under the SAME public pattern P1 abuses: the P1 refusal must not catch it.
    const r7 = await call("", "POST", "/integrations/odoo/password-reset/complete", { token: "ddw-bogus", password: "Another-2026!x", confirmation: "Another-2026!x" });
    check(tree, scen, "LEGIT", "anonymous password-reset completion reaches its handler (400: invalid link, not the backstop)",
      "400 false", `${r7.status} ${r7.json?.code === "SCOPE_FORBIDDEN_WRITE"}`);
    const r6 = await call("", "POST", "/integrations/odoo/invites/ddw-bogus-token/complete", { password: "Another-2026!x" });
    check(tree, scen, "LEGIT", "anonymous invite completion reaches its handler (404: invalid invite, not the backstop)",
      "404 -", `${r6.status} ${r6.json?.code || "-"}`);
    // Sign-out LAST for each: it ends the session. A client and a scoped member of staff must both be able to leave.
    for (const [who, cookie] of [["client", client.cookie], ["basic", basic.cookie]]) {
      const r4 = await call(cookie, "POST", "/integrations/odoo/signout");
      const after = await fetch(`${ORIGIN}/integrations/odoo/me`, { headers: { Cookie: cookie } });
      check(tree, scen, "LEGIT", `${who} can sign OUT`, 200, r4.status, r4.json?.error || "");
      check(tree, scen, "LEGIT", "  ...and the session really ended", 401, after.status);
    }
    const line = logs.split(LF).find((l) => l.includes("[default-deny] writes:")) || "";
    check(tree, scen, "BOOT", "the backstop states its policy and its denominator at boot", onFix, /one of \d+ declared route/.test(line), line.slice(0, 120) || "(no line)");
  } else {
    for (const [id, f] of Object.entries(SHADOWS)) {
      await injected(id, f, f.who);
      if (onFix) check(tree, scen, "FLAG", `${id}: boot names it — "${f.flag}"`, true, logs.includes(f.flag));
    }
    // ── the verbs, at declared paths ──────────────────────────────────────────────────────────────
    for (const [id, f] of Object.entries(SHADOW_VERBS)) await injectedVerb(id, f, "basic");
    for (const [who, cookie] of [["Administrator", admin.cookie], ["basic", basic.cookie]]) {
      const n = await raw(cookie, NODE_DECLARED.method, NODE_DECLARED.path);
      check(tree, scen, "NODE", `${NODE_DECLARED.label}: ${who} — Node's parser answers 400, no handler runs`, "400 no canary", `${n.status} ${leaked(n)}`);
    }
    // THE RECORDED GAP: these rows WANT the leak. Closing the gap turns them red and forces the record to change.
    for (const [id, g] of Object.entries(GAPS)) {
      const a = await call(admin.cookie, g.method, g.path);
      check(tree, scen, "REACH", `${id}: the injected middleware is live — the Administrator receives the canary`, CANARY, a.json?.leaked ?? `status ${a.status}`);
      const b = await call(basic.cookie, g.method, g.path);
      check(tree, scen, "GAP", `${g.label}: scoped staff RECEIVE the mail host — the recorded gap, NOT covered`, "LEAKED", leaked(b), `status ${b.status} ${b.json?.code || ""}`);
    }
    // M1: a legitimate declared write the check cannot see must fail CLOSED — loud, and nothing written.
    const t1 = `ddw m1 ${crypto.randomBytes(3).toString("hex")}`;
    const m1a = await call(admin.cookie, "POST", "/integrations/odoo/personal-tasks", { title: t1 });
    check(tree, scen, "REACH", "M1: the moved route still works — the Administrator creates a to-do (201, on disk)", "201 1",
      `${m1a.status} ${(readJson(path.join(data, "personal-tasks.json")) || []).find((t) => t.title === t1)?.ownerAccountId ?? "absent"}`);
    const t2 = `ddw m1 ${crypto.randomBytes(3).toString("hex")}`;
    const m1b = await call(basic.cookie, "POST", "/integrations/odoo/personal-tasks", { title: t2 });
    check(tree, scen, "M1", "M1 a declared route on a sub-router: scoped staff get the LOUD refusal", "403 SCOPE_FORBIDDEN_WRITE",
      `${m1b.status} ${m1b.json?.code || "-"}`);
    check(tree, scen, "M1", "  ...and NOTHING was written — never a request that gets through", "absent",
      String((readJson(path.join(data, "personal-tasks.json")) || []).find((t) => t.title === t2)?.ownerAccountId ?? "absent"));
    if (onFix) check(tree, scen, "FLAG", "M1: boot names it — STALE declaration (no such route): POST /integrations/odoo/personal-tasks", true,
      logs.includes("STALE declaration (no such route): POST /integrations/odoo/personal-tasks"));
    const db = logs.split(LF).find((l) => l.includes("[default-deny] boot:")) || "";
    if (onFix) check(tree, scen, "FLAG", "the default-deny boot line is present and counts what no scoped write can pass", true,
      /\[default-deny\] boot: [1-9]/.test(db), db.slice(0, 160) || "(no line)");
  }
  await stop();
}

let crashed = null;
try {
  for (const scen of ["A", "B"]) {
    if (scen === "B" && process.env.DDW_FORMS) continue; // the subset knob measures scenario A only
    await grade("FIX", FIX, scen);
    if (process.env.DDW_SKIP_BASE !== "1") await grade("BASE", BASE, scen);
  }
} catch (e) { crashed = e; }
try { mock.close(); } catch {}

const pad = (v, n) => (String(v) + " ".repeat(n)).slice(0, n);
let fixRows = 0, fixPass = 0;
for (const r of rows) {
  if (r.tree === "FIX") { fixRows += 1; if (r.ok) fixPass += 1; }
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.tree, 4)} ${r.scen} ${pad(r.cls, 5)} ${pad(r.name, 100)} want=${pad(r.want, 26)} got=${pad(r.got, 26)} ${r.note}`);
}
const baseRed = rows.filter((r) => r.tree === "BASE" && !r.ok).map((r) => `${r.cls} ${r.name.trim()}`);
console.log(`\nFIX: ${fixPass}/${fixRows} passed`);
if (process.env.DDW_SKIP_BASE !== "1") console.log(`BASE: ${baseRed.length} row(s) red — ${baseRed.length ? "the backstop is what makes these pass" : "NOTHING discriminates; the matrix proves nothing"}`);
console.log(`canary host planted: ${CANARY}`);
if (crashed) { console.error("COULD NOT LOOK:", crashed.stack || crashed); }
if (process.env.DDW_OUT) fs.writeFileSync(process.env.DDW_OUT, JSON.stringify({ rows, canary: CANARY }, null, 1));
process.exit(crashed ? 2 : fixPass === fixRows ? 0 : 1);
