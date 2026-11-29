// R-11 — the two client blockers: stage-phase collisions (UID 1304) and the attachment allowlist
// (UID 1276 / AUD-T1-09).
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// The live host is never contacted (its name sits in ODOO_URL's PATH so rejectNonTestServerWrite permits
// the write; the HOSTNAME is asserted loopback before boot).
//
// ASSERTIONS ARE ON RECORDED EFFECTS — the DOMAIN ARGS the server sent to Odoo, the wire payload, the
// ledger text, and on-disk state. Not status codes, not source reading.
//
// THE MOCK HONOURS `order` AND `limit`, in that order. A mock that slices before sorting returns a
// different page than the server asked for, which makes any "the predicate is inside the limit" claim
// vacuous — the exact trap this brief names.
//
// No real identities: every fixture value here is synthetic.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-r11-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r11-sessions");
const MOCK_PORT = 5161, API_PORT = 5160, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const CLIENT_PARTNER = 700, TASK = 4001, TASK_FOREIGN = 4002, TASK_INTERNAL = 4003;
const PROJECT = 3001, PROJECT_FOREIGN = 3002;

// ── attachments: one of each provenance, so the allowlist can be told from a longer denylist ────────
const ATT_CLIENT_OWN = 8001;    // client upload, marked
const ATT_PUBLIC_MSG = 8002;    // linked to a public comment
const ATT_INTERNAL_MSG = 8003;  // linked to an internal note
const ATT_NO_MESSAGE = 8004;    // THE DEFECT: staff file, no parent message, no marker
const ATT_NOVEL = 8005;         // a synthetic NEW provenance nobody enumerated — must be withheld

let attachments = [];
let messages = [];
const resetOdoo = () => {
  attachments = [
    { id: ATT_CLIENT_OWN, name: "client-own.pdf", mimetype: "application/pdf", file_size: 11, create_date: "2026-01-05 10:00:00", res_model: "project.task", res_id: TASK, description: `[[KZUP|client:${CLIENT_PARTNER}]]`, datas: "UEs=" },
    { id: ATT_PUBLIC_MSG, name: "shared-by-note.pdf", mimetype: "application/pdf", file_size: 22, create_date: "2026-01-04 10:00:00", res_model: "project.task", res_id: TASK, description: false, datas: "UEs=" },
    { id: ATT_INTERNAL_MSG, name: "internal.pdf", mimetype: "application/pdf", file_size: 33, create_date: "2026-01-03 10:00:00", res_model: "project.task", res_id: TASK, description: false, datas: "UEs=" },
    { id: ATT_NO_MESSAGE, name: "erp-upload.pdf", mimetype: "application/pdf", file_size: 44, create_date: "2026-01-06 10:00:00", res_model: "project.task", res_id: TASK, description: false, datas: "UEs=" },
    { id: ATT_NOVEL, name: "novel-provenance.pdf", mimetype: "application/pdf", file_size: 55, create_date: "2026-01-07 10:00:00", res_model: "project.task", res_id: TASK, description: "some future marker nobody enumerated", datas: "UEs=" },
  ];
  messages = [
    { id: 9001, model: "project.task", res_id: TASK, message_type: "comment", subtype_id: [1, "Discussions"], attachment_ids: [ATT_PUBLIC_MSG], body: "<p>shared</p>", author_id: [5, "Staff"], date: "2026-01-04 10:00:00" },
    { id: 9002, model: "project.task", res_id: TASK, message_type: "comment", subtype_id: [2, "Note"], attachment_ids: [ATT_INTERNAL_MSG], body: "<p>internal</p>", author_id: [5, "Staff"], date: "2026-01-03 10:00:00" },
  ];
};
resetOdoo();

const tasks = [
  { id: TASK, name: "Collect docs", project_id: [PROJECT, "Client Project"], partner_id: [CLIENT_PARTNER, "Client Co"], user_ids: [], stage_id: [11, "Data Collection"], state: "01_in_progress", date_deadline: false, priority: "1", company_id: false, description: "", parent_id: false, child_ids: [], tag_ids: [], recurring_task: false, recurrence_id: false, date_last_stage_update: false, create_date: "2026-01-01 00:00:00", allocated_hours: 0, color: 0, milestone_id: false },
  { id: TASK_FOREIGN, name: "Other client task", project_id: [PROJECT_FOREIGN, "Other Project"], partner_id: [999, "Other Co"], user_ids: [], stage_id: [11, "Data Collection"], state: "01_in_progress", date_deadline: false, priority: "1", company_id: false, description: "", parent_id: false, child_ids: [], tag_ids: [], recurring_task: false, recurrence_id: false, date_last_stage_update: false, create_date: "2026-01-01 00:00:00", allocated_hours: 0, color: 0, milestone_id: false },
  { id: TASK_INTERNAL, name: "Internal work", project_id: [PROJECT, "Client Project"], partner_id: [CLIENT_PARTNER, "Client Co"], user_ids: [], stage_id: [12, "Internal Review"], state: "01_in_progress", date_deadline: false, priority: "1", company_id: false, description: "", parent_id: false, child_ids: [], tag_ids: [], recurring_task: false, recurrence_id: false, date_last_stage_update: false, create_date: "2026-01-01 00:00:00", allocated_hours: 0, color: 0, milestone_id: false },
];
const projects = [
  { id: PROJECT, name: "Client Project", partner_id: [CLIENT_PARTNER, "Client Co"], user_id: [5, "Staff"], task_count: 2, active: true, company_id: false, date_start: "2026-01-01", date: false, description: "", color: 0, allow_milestones: false, stage_id: false },
  { id: PROJECT_FOREIGN, name: "Other Project", partner_id: [999, "Other Co"], user_id: [5, "Staff"], task_count: 1, active: true, company_id: false, date_start: "2026-01-01", date: false, description: "", color: 0, allow_milestones: false, stage_id: false },
];
const stagesOdoo = [{ id: 11, name: "Data Collection" }, { id: 12, name: "Internal Review" }];
const subtypes = [{ id: 1, name: "Discussions" }, { id: 2, name: "Note" }];

const recordedDomains = [];   // every search_read domain the server sent, with its kwargs

const MODELS = {
  "ir.attachment": () => attachments, "mail.message": () => messages, "project.task": () => tasks,
  "project.project": () => projects, "project.task.type": () => stagesOdoo, "mail.message.subtype": () => subtypes,
  "res.partner": () => [{ id: CLIENT_PARTNER, name: "Client Co", is_company: true }],
  "res.users": () => [], "res.company": () => [], "crm.lead": () => [], "account.move": () => [],
  "crm.stage": () => [], "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
  "project.milestone": () => [], "ir.model.data": () => [{ id: 1, res_id: 1, name: "mt_comment", module: "mail" }],
};
const FIELDS = {
  "ir.attachment": ["id", "name", "mimetype", "file_size", "create_date", "res_model", "res_id", "description", "datas"],
  "mail.message": ["id", "model", "res_id", "message_type", "subtype_id", "attachment_ids", "body", "author_id", "date"],
  "project.task": ["id", "name", "project_id", "partner_id", "user_ids", "stage_id", "state", "date_deadline", "priority", "company_id", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id"],
  "project.project": ["id", "name", "partner_id", "user_id", "task_count", "active", "company_id", "date_start", "date", "description", "color", "allow_milestones", "stage_id"],
  "project.task.type": ["id", "name"], "mail.message.subtype": ["id", "name"],
  "ir.model.data": ["id", "res_id", "name", "module"], "res.partner": ["id", "name", "is_company"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));

const matchOne = (rec, [field, op, want]) => {
  const v = rec[field];
  const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") return (Array.isArray(want) ? want : [want]).map(String).includes(String(scalar));
  if (op === "not in") return !(Array.isArray(want) ? want : [want]).map(String).includes(String(scalar));
  if (op === "like" || op === "ilike") return String(scalar ?? "").toLowerCase().includes(String(want).toLowerCase());
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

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
        if (method === "check_object_reference") out = ["mail.message.subtype", 1];
        else if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") {
          recordedDomains.push({ model, domain: args[0], kwargs });
          let rows = applyDomain(all, args[0]);
          // ORDER BEFORE LIMIT — see the header. Slicing first answers a different question.
          if (kwargs.order) {
            const [f, dir] = String(kwargs.order).split(/\s+/);
            rows = rows.slice().sort((x, y) => String(x[f] ?? "").localeCompare(String(y[f] ?? "")));
            if ((dir || "asc").toLowerCase() === "desc") rows.reverse();
          }
          out = pick(kwargs.limit ? rows.slice(0, kwargs.limit) : rows, args[1] || kwargs.fields);
        }
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") { const ids = applyDomain(all, args[0]).map((r) => r.id); out = kwargs.limit ? ids.slice(0, kwargs.limit) : ids; }
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "write") { const ids = (args[0] || []).map(Number); for (const r of all) if (ids.includes(Number(r.id))) Object.assign(r, args[1]); out = true; }
        else if (method === "create") { const id = 9500 + all.length; all.push({ id, ...args[0] }); out = id; }
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const acct = (id, name, email, roleKey, clientId) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null,
  clientId: clientId ?? null, portalCategories: null, status: "active", inviteToken: null, passwordHash: hash(PW),
  createdAt: "2026-01-01T00:00:00.000Z", invitedBy: "r11" });
const ADMIN = acct(1, "Harness Admin", "admin@harness.test", "admin", null);
const CLIENT = acct(2, "Client User", "client@harness.test", "client", CLIENT_PARTNER);
const MANAGER = acct(3, "Manager User", "manager@harness.test", "manager", null);

for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([ADMIN, CLIENT, MANAGER], null, 1));
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  { name: "VAT Return", stages: { "Data Collection": ["Collect docs"] }, builtin: false, archived: false, stagePhases: { "data collection": "collection" } },
], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };

const cookies = {};
async function as(who, method, url, body) {
  if (!cookies[who.email]) {
    const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: who.email, password: PW }) });
    cookies[who.email] = (r.headers.get("set-cookie") || "").split(";")[0];
  }
  const r = await fetch(`${BASE}${url}`, { method, headers: { Cookie: cookies[who.email], "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
const ledger = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "audit-log.json"), "utf8")) || []; } catch { return []; } };

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

// ══ PRECONDITION ═════════════════════════════════════════════════════════════════════════════════
const pre = await as(CLIENT, "GET", `/integrations/odoo/tasks/${TASK}/evidence`);
check("PRECONDITION client evidence reachable", 200, pre.status, "if this fails every row below is meaningless");

// ══ R-2: THE ALLOWLIST ═══════════════════════════════════════════════════════════════════════════
const listed = (pre.json.attachments || []).map((a) => Number(a.id)).sort((a, b) => a - b);
check("R2-a client sees their OWN upload", true, listed.includes(ATT_CLIENT_OWN));
check("R2-b client sees the PUBLIC-message file", true, listed.includes(ATT_PUBLIC_MSG));
check("R2-c internal-note file withheld", false, listed.includes(ATT_INTERNAL_MSG));
check("R2-d THE DEFECT: message-less staff file withheld", false, listed.includes(ATT_NO_MESSAGE),
  "the ERP upload path can never join a denylist");
check("R2-e A NOVEL provenance is withheld BY DEFAULT", false, listed.includes(ATT_NOVEL),
  "this is what proves allowlist, not longer denylist");

// EVERYTHING DERIVED is withheld with the file — not just the bytes.
const names = (pre.json.attachments || []).map((a) => String(a.name));
check("R2-f no withheld FILENAME leaks", false, names.some((n) => /erp-upload|internal|novel/.test(n)));
check("R2-g no withheld SIZE leaks", false, (pre.json.attachments || []).some((a) => [33, 44, 55].includes(Number(a.size))));
check("R2-h no withheld TIMESTAMP leaks", false, (pre.json.attachments || []).some((a) => /2026-01-0[367]/.test(String(a.date))));
// create_date desc makes index 0 a recency oracle: the newest withheld file must not set the order.
check("R2-i index 0 is not a withheld file", true, listed.length === 0 || ![ATT_NO_MESSAGE, ATT_NOVEL].includes(Number((pre.json.attachments || [])[0]?.id)));

// THE PREDICATE IS IN THE DOMAIN, BEFORE THE LIMIT — asserted on the recorded args.
const attDomains = recordedDomains.filter((d) => d.model === "ir.attachment" && JSON.stringify(d.domain).includes("res_id"));
const listingDomain = attDomains.find((d) => (d.kwargs || {}).limit === 100);
check("R2-j listing predicate is IN the domain", true,
  Boolean(listingDomain) && JSON.stringify(listingDomain.domain).includes('"in"'), JSON.stringify(listingDomain?.domain || []).slice(0, 90));
check("R2-k the domain carries a LIMIT (so order matters)", 100, listingDomain?.kwargs?.limit);
check("R2-l ordering still create_date desc", "create_date desc", listingDomain?.kwargs?.order);

// ══ BOTH GATES INDEPENDENTLY ═════════════════════════════════════════════════════════════════════
const dl = async (who, id) => (await as(who, "GET", `/integrations/odoo/attachments/${id}/download`)).status;
check("R2-m download-by-known-id refuses the defect file", 403, await dl(CLIENT, ATT_NO_MESSAGE),
  "reachable without the listing");
check("R2-n download refuses the novel file", 403, await dl(CLIENT, ATT_NOVEL));
check("R2-o download refuses the internal file", 403, await dl(CLIENT, ATT_INTERNAL_MSG));
check("R2-p client CAN download their own", 200, await dl(CLIENT, ATT_CLIENT_OWN));
check("R2-q client CAN download the shared one", 200, await dl(CLIENT, ATT_PUBLIC_MSG));

// discriminators
check("R2-r foreign task evidence refused", 403, (await as(CLIENT, "GET", `/integrations/odoo/tasks/${TASK_FOREIGN}/evidence`)).status);
check("R2-s internal-phase task refused", 403, (await as(CLIENT, "GET", `/integrations/odoo/tasks/${TASK_INTERNAL}/evidence`)).status);
check("R2-t admin still sees everything", true, ((await as(ADMIN, "GET", `/integrations/odoo/tasks/${TASK}/evidence`)).json.attachments || []).length >= 5);

// ══ THE STAFF SHARE ACTION ═══════════════════════════════════════════════════════════════════════
const shareRes = await as(ADMIN, "POST", `/integrations/odoo/attachments/${ATT_NO_MESSAGE}/share`, { shared: true });
check("R2-u staff can share a document", true, shareRes.status < 400, `status ${shareRes.status}`);
const afterShare = (await as(CLIENT, "GET", `/integrations/odoo/tasks/${TASK}/evidence`)).json.attachments || [];
check("R2-v RECORDED EFFECT: shared file now listed", true, afterShare.some((a) => Number(a.id) === ATT_NO_MESSAGE));
check("R2-w and now downloadable", 200, await dl(CLIENT, ATT_NO_MESSAGE));
check("R2-x the share is in the ledger", true, ledger().some((e) => /shared document/i.test(String(e.message || ""))));
const unshare = await as(ADMIN, "POST", `/integrations/odoo/attachments/${ATT_NO_MESSAGE}/share`, { shared: false });
check("R2-y unshare withdraws it again", false,
  ((await as(CLIENT, "GET", `/integrations/odoo/tasks/${TASK}/evidence`)).json.attachments || []).some((a) => Number(a.id) === ATT_NO_MESSAGE),
  `unshare status ${unshare.status}`);
check("R2-z a CLIENT cannot share", 403, (await as(CLIENT, "POST", `/integrations/odoo/attachments/${ATT_PUBLIC_MSG}/share`, { shared: true })).status);

// ══ R-1: THE STAGE-PHASE COLLISION ═══════════════════════════════════════════════════════════════
const collectionBefore = ((await as(CLIENT, "GET", "/integrations/odoo/data")).json.tasks || [])
  .filter((t) => String(t.phase || "") === "collection").map((t) => Number(t.id));
check("R1-a client starts with a non-empty collection set", true, collectionBefore.length > 0, JSON.stringify(collectionBefore));

// THE MEASURED ESCALATION: a colliding declaration from an authorised principal.
const collide = await as(ADMIN, "POST", "/integrations/odoo/services", {
  name: "Rival Service", stages: { "Data Collection": [{ name: "Collect", requires: "document" }] }, stagePhases: { "Data Collection": "internal" } });
check("R1-b the colliding template is REFUSED", true, collide.status >= 400, `status ${collide.status}`);
check("R1-c refusal names the conflict", true, /ambiguous|conflict/i.test(String(collide.json.error || "")), String(collide.json.error || "").slice(0, 70));
const collectionAfter = ((await as(CLIENT, "GET", "/integrations/odoo/data")).json.tasks || [])
  .filter((t) => String(t.phase || "") === "collection").map((t) => Number(t.id));
check("R1-d RECORDED EFFECT: collection set unchanged", JSON.stringify(collectionBefore), JSON.stringify(collectionAfter),
  "at base this went to []");
check("R1-e client evidence still 200", 200, (await as(CLIENT, "GET", `/integrations/odoo/tasks/${TASK}/evidence`)).status);

// A COLLISION INSIDE ONE MAP is refused rather than merged (no silent survivor).
const intra = await as(ADMIN, "POST", "/integrations/odoo/services", {
  name: "Intra Collide", stages: { "Review": [{ name: "Check", requires: "document" }] }, stagePhases: { "Review": "internal", "review": "collection" } });
check("R1-f intra-map case collision refused", 400, intra.status);
check("R1-g refusal names both spellings", true, /capitalisation/i.test(String(intra.json.error || "")));

// BOTH DIRECTIONS — a legitimate template that changes no phase still succeeds.
const ok = await as(ADMIN, "POST", "/integrations/odoo/services", {
  name: "Harmless Service", stages: { "Fieldwork": [{ name: "Do work", requires: "document" }] }, stagePhases: { "Fieldwork": "internal" } });
check("R1-h a legitimate template still succeeds", true, ok.status < 400, `status ${ok.status}`);
check("R1-i and it reports its phase effect", true, Array.isArray(ok.json.phaseEffect), JSON.stringify(ok.json.phaseEffect || []).slice(0, 60));

// A CONTRADICTION THAT DOES NOT CHANGE THE RENDERED PHASE IS STILL REFUSED. "Harmless Service" above
// declared fieldwork=internal; declaring it collection now makes the name unresolvable, which is ALSO
// served as internal — so nothing a client sees changes, and an effect-delta check cannot see it. The
// ambiguity is the defect, not the delta.
const masked = await as(ADMIN, "POST", "/integrations/odoo/services", {
  name: "Phase Changer", stages: { "Fieldwork": [{ name: "Do work", requires: "document" }] }, stagePhases: { "Fieldwork": "collection" } });
check("R1-j masked contradiction is still refused", 409, masked.status,
  "both sides render as internal, so a delta check misses it");

// THE OPERATOR IS TOLD — a genuine phase change reports what changed, on the wire and in the ledger.
const changer = await as(ADMIN, "POST", "/integrations/odoo/services", {
  name: "Reporting Service", stages: { "Signoff": [{ name: "Sign", requires: "document" }] }, stagePhases: { "Signoff": "collection" } });
check("R1-j2 a real phase change is reported on the wire", true,
  Array.isArray(changer.json.phaseEffect) && changer.json.phaseEffect.length > 0, JSON.stringify(changer.json.phaseEffect || []).slice(0, 80));
check("R1-k and recorded in the ledger", true,
  ledger().some((e) => /client visibility changed/i.test(String(e.message || ""))),
  (ledger().slice(-1)[0] || {}).message?.slice(0, 70));

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 46)} want=${pad(r.want, 12)} got=${pad(r.got, 12)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
