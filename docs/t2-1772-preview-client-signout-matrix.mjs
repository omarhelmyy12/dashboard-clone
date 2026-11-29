// 1772 — THE RECONCILIATION PREVIEW CLIENT CLOSES ITS SESSION ON SUCCESS AND ON ERROR, AND REPORTS A FAILED SIGN-OUT.
// docs/uid1734-reconciliation-preview-client.mjs signs in as the Administrator and used to drop only its copy of the
// cookie, leaving the server-side session alive after a preview and after every error. It now signs out in `finally`
// whenever sign-in gave it a session, and a sign-out that fails is reported instead of swallowed.
//
// LOCAL TEST SERVER ONLY: a plain loopback HTTP server that plays the four routes the client uses (sign-in, me,
// preview, sign-out) and counts the sessions it has open. No application server, no Odoo, no real credential.
//
// Rows: SUCCESS (ledger returned, session closed); ERROR x3 (preview refused, not an Administrator, a preview that
// breaks the contract: each throws its own code and the session is closed); NO SESSION (a refused sign-in has nothing
// to close, and no sign-out is sent); REPORTED (a failing sign-out after a successful preview ends in SIGNOUT_FAILED
// with the ledger already printed; after a failed preview the original code stands and its message says so).
//
// Run: node docs/t2-1772-preview-client-signout-matrix.mjs            (T2RC_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(process.env.T2RC_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const { runReconciliationPreview } = await import(pathToFileURL(path.join(APP, "docs", "uid1734-reconciliation-preview-client.mjs")).href);
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });

const PASSWORD = "Local-Test-Only-2026!";
const sessions = new Set(); const calls = [];
let mode = {};
const validPreview = () => ({ mode: "preview", businessWrites: 0, odooCalls: 0, previewToken: crypto.randomBytes(24).toString("hex"),
  matched: [{ id: 5, person: "Synthetic Person", companyKey: "company-one",
    before: { name: "Synthetic Person", position: "Tax Manager", roleTemplateKey: "staff_oversight", companyId: 1 },
    after: { name: "Synthetic Person", position: "Tax Manager", roleTemplateKey: "staff_oversight", companyId: 1 } }],
  missing: [], skipped: [], legacyMigrations: [], conflicts: [],
  matchedCount: 1, changedCount: 0, legacyMigrationCount: 0, missingCount: 0, skippedCount: 0, conflictCount: 0,
  readCounts: { people: 1, skipped: 0, sheets: [{ sheet: "Sheet One", people: 1, rowsSeen: 1, skipped: 0 }] }, expectedPeople: null });
const server = http.createServer((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    calls.push(`${req.method} ${req.url}`);
    const sid = (String(req.headers.cookie || "").match(/kozman\.sid=([^;\s]+)/) || [])[1] || null;
    const json = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
    if (req.url === "/integrations/odoo/signin") {
      let body = {}; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
      if (mode.signin === "refuse" || body.password !== PASSWORD) return json(401, { error: "Invalid email or password." });
      const id = crypto.randomBytes(16).toString("hex"); sessions.add(id);
      return json(200, { ok: true }, { "set-cookie": `kozman.sid=${id}; Path=/; HttpOnly` });
    }
    if (!sid || !sessions.has(sid)) return json(401, { error: "Not authenticated." });
    if (req.url === "/integrations/odoo/me") {
      const admin = mode.me !== "not-admin";
      return json(200, { account: { status: "active", roleKey: admin ? "admin" : "employee", roleTemplateKey: admin ? "administrator" : "staff_basic" } });
    }
    if (req.url === "/integrations/odoo/admin/account-reconciliation") {
      if (mode.preview === "refuse") return json(409, { error: "Preview blocked in this test.", code: "PREVIEW_BLOCKED" });
      if (mode.preview === "broken") return json(200, { mode: "preview", businessWrites: 1 });
      return json(200, validPreview());
    }
    if (req.url === "/integrations/odoo/signout") {
      if (mode.signout === "fail") return json(500, { error: "Sign-out failed in this test." });
      sessions.delete(sid); return json(200, { ok: true });
    }
    return json(404, { error: "Not found." });
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "t2rc-"));
const workbookPath = path.join(root, "synthetic.xlsx");
fs.writeFileSync(workbookPath, Buffer.from("synthetic workbook bytes for a local test server"));

async function run(m) {
  mode = m; sessions.clear(); calls.length = 0;
  const printed = [];
  let error = null; let ledger = null;
  try {
    ledger = await runReconciliationPreview({ origin, workbookPath, allowInsecureLoopback: true, output: (v) => printed.push(v),
      credentialsProvider: async () => ({ email: "operator@t2rc.example.test", password: PASSWORD }) });
  } catch (e) { error = e; }
  return { error, ledger, printed, open: sessions.size, signouts: calls.filter((c) => c === "POST /integrations/odoo/signout").length };
}

const ok = await run({});
check("SUCCESS the preview returns its ledger", [null, 1], [ok.error?.code ?? null, ok.ledger?.peopleRead ?? null]);
check("SUCCESS the session is closed (signed out once, none left open)", [1, 0], [ok.signouts, ok.open]);
for (const [label, m, code] of [["preview refused", { preview: "refuse" }, "PREVIEW_REFUSED"], ["not an Administrator", { me: "not-admin" }, "ADMINISTRATOR_REQUIRED"],
  ["a preview that breaks the contract", { preview: "broken" }, "PREVIEW_CONTRACT_INVALID"]]) {
  const r = await run(m);
  check(`ERROR ${label}: its own code, and the session is closed`, [code, 1, 0], [r.error?.code ?? null, r.signouts, r.open]);
}
const none = await run({ signin: "refuse" });
check("NO SESSION a refused sign-in has nothing to close: no sign-out is sent", ["AUTHENTICATION_REFUSED", 0, 0], [none.error?.code ?? null, none.signouts, none.open]);
const failOk = await run({ signout: "fail" });
check("REPORTED a failed sign-out after a successful preview ends in SIGNOUT_FAILED", ["SIGNOUT_FAILED", 1], [failOk.error?.code ?? null, failOk.error?.exitCode ?? null]);
check("REPORTED   ...with the ledger already printed, and the message says the session may still be active", [true, true],
  [failOk.printed.some((p) => /"peopleRead": 1/.test(p)), /may still be active/.test(String(failOk.error?.message || ""))]);
const failErr = await run({ preview: "refuse", signout: "fail" });
check("REPORTED after a failed preview the original code stands and the message adds the failed sign-out", ["PREVIEW_REFUSED", true, true],
  [failErr.error?.code ?? null, /sign-out failed/.test(String(failErr.error?.message || "")), failErr.error?.signOutFailed === true]);

server.close(); fs.rmSync(root, { recursive: true, force: true });
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1772 preview client signs out: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
