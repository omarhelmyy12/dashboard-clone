#!/usr/bin/env node
// UID 1734 — one-shot, preview-only operator client. Credentials, session material, workbook bytes
// and the server-issued preview token stay in process memory. The CLI has no apply mode and no
// origin override: production always uses the approved HTTPS application origin below.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PRODUCTION_ORIGIN = "https://testodoo.kozman.co";
const SIGNIN_PATH = "/integrations/odoo/signin";
const ME_PATH = "/integrations/odoo/me";
const PREVIEW_PATH = "/integrations/odoo/admin/account-reconciliation";
const SIGNOUT_PATH = "/integrations/odoo/signout";
const MAX_WORKBOOK_BYTES = 10 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

export class PreviewClientError extends Error {
  constructor(code, message, exitCode = 2) {
    super(message);
    this.name = "PreviewClientError";
    this.code = code;
    this.exitCode = exitCode;
  }
}

const fail = (code, message, exitCode = 2) => { throw new PreviewClientError(code, message, exitCode); };
const cleanCode = (value) => /^[A-Z][A-Z0-9_]{0,79}$/.test(String(value || "")) ? String(value) : null;

function validateOrigin(origin, allowInsecureLoopback) {
  let parsed;
  try { parsed = new URL(origin); } catch { fail("ORIGIN_INVALID", "The application origin is invalid."); }
  const loopback = parsed.protocol === "http:" && ["127.0.0.1", "::1", "localhost"].includes(parsed.hostname);
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash
      || (parsed.protocol !== "https:" && !(allowInsecureLoopback === true && loopback))) {
    fail("ORIGIN_REFUSED", "Only the approved HTTPS origin is allowed.");
  }
  return parsed;
}

function parseJsonBuffer(buffer, fallbackCode) {
  try { return JSON.parse(buffer.toString("utf8")); }
  catch { fail(fallbackCode, "The application returned an invalid response."); }
  finally { buffer.fill(0); }
}

function request(origin, requestPath, { method = "GET", headers = {}, writeBody = null } = {}) {
  const url = new URL(requestPath, origin);
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(url, { method, headers, timeout: 30_000 }, (res) => {
      const chunks = []; let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new PreviewClientError("RESPONSE_TOO_LARGE", "The application response exceeded the safe limit."));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        const raw = Buffer.concat(chunks);
        if (Number(res.statusCode) >= 300 && Number(res.statusCode) < 400) {
          raw.fill(0);
          reject(new PreviewClientError("REDIRECT_REFUSED", "An unexpected redirect was refused."));
          return;
        }
        resolve({ status: Number(res.statusCode) || 0, headers: res.headers, raw });
      });
    });
    req.on("timeout", () => req.destroy(new PreviewClientError("REQUEST_TIMEOUT", "The application request timed out.")));
    req.on("error", (error) => reject(error instanceof PreviewClientError
      ? error : new PreviewClientError("REQUEST_FAILED", "The application request failed.")));
    try {
      if (writeBody) writeBody(req);
      else req.end();
    } catch {
      req.destroy();
      reject(new PreviewClientError("REQUEST_FAILED", "The application request failed."));
    }
  });
}

function jsonBodyRequest(origin, requestPath, value) {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  return request(origin, requestPath, {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": String(body.length) },
    writeBody: (req) => req.end(body),
  }).finally(() => body.fill(0));
}

function sessionCookie(headers) {
  const values = Array.isArray(headers["set-cookie"]) ? headers["set-cookie"] : [];
  const cookie = values.map((value) => String(value).split(";", 1)[0])
    .find((value) => value.startsWith("kozman.sid="));
  if (!cookie || !/^kozman\.sid=[^\s;,]+$/.test(cookie)) {
    fail("SESSION_COOKIE_MISSING", "The authenticated session was not established.");
  }
  return cookie;
}

function previewWorkbook(origin, cookie, workbook, expectedPeople = null) {
  // expectedPeople, when the operator states it, makes the SERVER check the number of people read.
  const prefix = Buffer.from(expectedPeople === null
    ? '{"mode":"preview","workbookBase64":"'
    : `{"mode":"preview","expectedPeople":${expectedPeople},"workbookBase64":"`, "utf8");
  const suffix = Buffer.from('"}', "utf8");
  const encodedLength = 4 * Math.ceil(workbook.length / 3);
  return request(origin, PREVIEW_PATH, {
    method: "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      "content-length": String(prefix.length + encodedLength + suffix.length),
    },
    writeBody: (req) => {
      req.write(prefix);
      const chunkBytes = 48 * 1024;
      for (let offset = 0; offset < workbook.length; offset += chunkBytes) {
        req.write(workbook.subarray(offset, Math.min(offset + chunkBytes, workbook.length)).toString("base64"));
      }
      req.end(suffix);
    },
  }).finally(() => { prefix.fill(0); suffix.fill(0); });
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function ledgerRow(row, fallbackPerson = null) {
  const after = row?.after && typeof row.after === "object" ? row.after : row;
  return {
    accountId: Number.isSafeInteger(Number(row?.id)) ? Number(row.id) : null,
    company: row?.companyKey || after?.companyId || row?.companyId || null,
    person: String(row?.person || after?.name || fallbackPerson || "").trim(),
    position: String(after?.position || row?.position || "").trim(),
    proposedRoleTemplate: String(after?.roleTemplateKey || row?.roleTemplateKey || "").trim(),
    classification: String(row?.classification || "").trim() || null,
  };
}

// `expectedPeople` is the number the OPERATOR typed. The client compares the preview against it itself —
// comparing the server's echo with the server's own count checks the server against the server.
export function sanitizePreviewLedger(payload, { expectedPeople = null } = {}) {
  if (!payload || payload.mode !== "preview" || payload.businessWrites !== 0 || payload.odooCalls !== 0
      || typeof payload.previewToken !== "string" || !payload.previewToken) {
    fail("PREVIEW_CONTRACT_INVALID", "The server did not confirm a zero-write preview.");
  }
  if (!Array.isArray(payload.matched) || !Array.isArray(payload.missing) || !Array.isArray(payload.skipped)
      || !Array.isArray(payload.legacyMigrations) || !Array.isArray(payload.conflicts)) {
    fail("PREVIEW_LEDGER_INVALID", "The preview ledger is incomplete or unsafe.");
  }
  const matched = payload.matched.map((row) => ledgerRow(row));
  const proposedUpdates = payload.matched.filter((row) => !sameValue(row?.before, row?.after)).map((row) => ledgerRow(row));
  const legacyMigrations = payload.legacyMigrations.map((row) => ledgerRow(row));
  const proposedCreations = payload.missing.map((row) => ledgerRow(row));
  if ([...matched, ...proposedCreations].some((row) => !row.person || !row.position || !row.proposedRoleTemplate)) {
    fail("PREVIEW_LEDGER_INVALID", "The preview ledger is missing required operator-review fields.");
  }
  if (Number(payload.matchedCount) !== matched.length || Number(payload.changedCount) !== proposedUpdates.length
      || Number(payload.legacyMigrationCount) !== legacyMigrations.length
      || Number(payload.missingCount) !== proposedCreations.length || Number(payload.skippedCount) !== payload.skipped.length
      || Number(payload.conflictCount) !== payload.conflicts.length) {
    fail("PREVIEW_LEDGER_INVALID", "The preview ledger totals do not match its review rows.");
  }
  // The server must account for every person it read, sheet by sheet; a preview that cannot is refused
  // here rather than shown — an unexplained count is exactly how a partial read looks like success.
  const counts = payload.readCounts;
  const sheetCountsValid = Array.isArray(counts?.sheets) && counts.sheets.length > 0 && counts.sheets.every((sheet) =>
    typeof sheet?.sheet === "string" && [sheet.people, sheet.rowsSeen, sheet.skipped].every((n) => Number.isSafeInteger(n) && n >= 0)
    && sheet.rowsSeen >= sheet.people + sheet.skipped);
  const sheetNames = sheetCountsValid ? counts.sheets.map((sheet) => sheet.sheet) : [];
  const accounted = sheetCountsValid && Number.isSafeInteger(counts.people) && counts.people >= 1
    && new Set(sheetNames).size === sheetNames.length
    && counts.sheets.reduce((n, sheet) => n + sheet.people, 0) === counts.people
    && counts.sheets.reduce((n, sheet) => n + sheet.skipped, 0) === counts.skipped
    && counts.people === matched.length + proposedCreations.length
    && counts.skipped === payload.skipped.length
    && payload.skipped.every((row) => sheetNames.includes(row?.sheet) && Number.isSafeInteger(row?.row) && row.row > 0)
    && (payload.expectedPeople === null || payload.expectedPeople === undefined || payload.expectedPeople === counts.people);
  if (!accounted) fail("PREVIEW_LEDGER_INVALID", "The preview does not account for every person it read.");
  if (expectedPeople !== null && (counts.people !== expectedPeople || payload.expectedPeople !== expectedPeople)) {
    fail("PREVIEW_COUNT_MISMATCH", `The preview read ${counts.people} people; you expected ${expectedPeople}.`);
  }
  const companyKeys = [...new Set([...matched, ...proposedCreations].map((row) => String(row.company)))].sort();
  const companies = companyKeys.map((key) => ({
    company: matched.find((row) => String(row.company) === key)?.company
      ?? proposedCreations.find((row) => String(row.company) === key)?.company,
    matched: matched.filter((row) => String(row.company) === key),
    proposedUpdates: proposedUpdates.filter((row) => String(row.company) === key),
    legacyMigrations: legacyMigrations.filter((row) => String(row.company) === key),
    proposedCreations: proposedCreations.filter((row) => String(row.company) === key),
  }));
  return {
    operation: "UID 1734 account-reconciliation preview",
    peopleRead: counts.people,
    expectedPeople: payload.expectedPeople ?? null,
    sheets: counts.sheets.map((sheet) => ({ sheet: sheet.sheet, rowsSeen: sheet.rowsSeen, people: sheet.people, skipped: sheet.skipped })),
    companies,
    matched,
    proposedUpdates,
    legacyMigrations,
    proposedCreations,
    skippedRows: payload.skipped.map((row) => ({ sheet: String(row?.sheet || ""), row: Number(row?.row) || null, reason: String(row?.reason || "validation-failure") })),
    conflicts: payload.conflicts.map((row) => ({ reason: String(row?.reason || "identity-conflict"),
      companies: Array.isArray(row?.companyKeys) ? row.companyKeys.map(String) : [],
      accountIds: Array.isArray(row?.accountIds) ? row.accountIds.map(Number).filter(Number.isSafeInteger) : [] })),
    validationFailures: [],
    totals: {
      matched: Number(payload.matchedCount) || 0,
      proposedUpdates: Number(payload.changedCount) || 0,
      legacyMigrations: Number(payload.legacyMigrationCount) || 0,
      proposedCreations: Number(payload.missingCount) || 0,
      skipped: Number(payload.skippedCount) || 0,
      conflicts: Number(payload.conflictCount) || 0,
    },
    businessWrites: 0,
    odooCalls: 0,
    applyCalled: false,
    invitationsSent: 0,
    stoppedBeforeApply: true,
  };
}

function refusal(response, stage) {
  const payload = parseJsonBuffer(response.raw, `${stage}_RESPONSE_INVALID`);
  const code = cleanCode(payload?.code);
  fail(`${stage}_REFUSED`, `${stage.replaceAll("_", " ")} was refused (HTTP ${response.status}${code ? `, ${code}` : ""}).`, 1);
}

// 1772 — THE SESSION IS CLOSED ON EVERY PATH, AND A FAILED SIGN-OUT IS REPORTED, NOT SWALLOWED. The client signs in as
// the Administrator and used to drop only its copy of the cookie, leaving the server-side session alive (8 hours,
// rolling) after a preview and after every error. It now signs out in `finally`, whenever sign-in gave it a session.
// Returns null when the server confirmed the sign-out, otherwise what went wrong.
async function signOut(origin, cookie) {
  try {
    const response = await request(origin, SIGNOUT_PATH, { method: "POST",
      headers: { cookie, "content-type": "application/json", "content-length": "2" }, writeBody: (req) => req.end("{}") });
    response.raw.fill(0);
    return response.status === 200 ? null : `HTTP ${response.status}`;
  } catch (error) {
    return error instanceof PreviewClientError ? error.code : "REQUEST_FAILED";
  }
}

export async function runReconciliationPreview({
  origin = PRODUCTION_ORIGIN,
  workbookPath,
  credentialsProvider,
  output = (value) => process.stdout.write(`${value}\n`),
  allowInsecureLoopback = false,
  expectedPeople = null,
} = {}) {
  const parsedOrigin = validateOrigin(origin, allowInsecureLoopback);
  if (expectedPeople !== null && (!Number.isSafeInteger(expectedPeople) || expectedPeople <= 0)) {
    fail("ARGUMENTS_INVALID", "The expected number of people must be a positive whole number.");
  }
  if (typeof workbookPath !== "string" || !workbookPath || path.extname(workbookPath).toLowerCase() !== ".xlsx") {
    fail("WORKBOOK_REQUIRED", "Provide one local .xlsx workbook path.");
  }
  if (typeof credentialsProvider !== "function") fail("CREDENTIAL_PROMPT_REQUIRED", "Interactive credential entry is required.");
  let workbook = null; let credentials = null; let cookie = null; let previewPayload = null;
  let failure = null; let result = null; let signOutFailure = null;
  try {
    workbook = fs.readFileSync(path.resolve(workbookPath));
    if (!workbook.length || workbook.length > MAX_WORKBOOK_BYTES) fail("WORKBOOK_INVALID", "The workbook is empty or exceeds the safe limit.");
    credentials = await credentialsProvider();
    if (!credentials || typeof credentials.email !== "string" || !credentials.email.trim()
        || typeof credentials.password !== "string" || !credentials.password) {
      fail("CREDENTIALS_REQUIRED", "Administrator credentials are required.");
    }
    const signin = await jsonBodyRequest(parsedOrigin, SIGNIN_PATH, {
      email: credentials.email.trim(), password: credentials.password,
    });
    credentials.email = ""; credentials.password = ""; credentials = null;
    if (signin.status !== 200) refusal(signin, "AUTHENTICATION");
    const signinPayload = parseJsonBuffer(signin.raw, "AUTHENTICATION_RESPONSE_INVALID");
    if (signinPayload?.ok !== true) fail("AUTHENTICATION_RESPONSE_INVALID", "Authentication did not establish an active session.");
    cookie = sessionCookie(signin.headers);

    const me = await request(parsedOrigin, ME_PATH, { headers: { cookie } });
    if (me.status !== 200) refusal(me, "ADMINISTRATOR_VERIFICATION");
    const mePayload = parseJsonBuffer(me.raw, "ADMINISTRATOR_RESPONSE_INVALID");
    if (mePayload?.account?.status !== "active" || mePayload.account.roleKey !== "admin"
        || mePayload.account.roleTemplateKey !== "administrator") {
      fail("ADMINISTRATOR_REQUIRED", "The authenticated account is not an active Administrator.", 1);
    }

    const preview = await previewWorkbook(parsedOrigin, cookie, workbook, expectedPeople);
    if (preview.status !== 200) {
      // A count refusal carries the per-sheet counts: show WHERE the read fell short, then refuse.
      const refused = parseJsonBuffer(preview.raw, "PREVIEW_RESPONSE_INVALID");
      const code = cleanCode(refused?.code);
      // The server's own refusal names the sheet and row it could not read; show it, and the per-sheet
      // counts when a count refusal carries them. A malformed printout must never hide the refusal code.
      try {
        const reason = String(refused?.error || "").replace(/[^\x20-\x7e]/g, "").slice(0, 300);
        const sheets = Array.isArray(refused?.readCounts?.sheets) ? refused.readCounts.sheets.slice(0, 50).map((sheet) => ({
          sheet: String(sheet?.sheet ?? "").replace(/[^\x20-\x7e]/g, "").slice(0, 80), people: Number(sheet?.people) || 0,
          skipped: Number(sheet?.skipped) || 0, rowsSeen: Number(sheet?.rowsSeen) || 0 })) : null;
        output(JSON.stringify({ refused: code, reason, ...(sheets ? { peopleRead: Number(refused.readCounts.people) || 0, sheets } : {}) }, null, 2));
      } catch { /* the refusal below still carries the code */ }
      fail("PREVIEW_REFUSED", `PREVIEW was refused (HTTP ${preview.status}${code ? `, ${code}` : ""}).`, 1);
    }
    previewPayload = parseJsonBuffer(preview.raw, "PREVIEW_RESPONSE_INVALID");
    const ledger = sanitizePreviewLedger(previewPayload, { expectedPeople });
    previewPayload.previewToken = "";
    output(JSON.stringify(ledger, null, 2));
    result = ledger;
  } catch (error) {
    failure = error instanceof PreviewClientError ? error : new PreviewClientError("CLIENT_FAILED", "The reconciliation preview client stopped safely.");
  } finally {
    if (cookie) signOutFailure = await signOut(parsedOrigin, cookie); // 1772: on success AND on every error after sign-in
    if (workbook) workbook.fill(0);
    if (credentials) { credentials.email = ""; credentials.password = ""; }
    if (previewPayload && typeof previewPayload === "object") previewPayload.previewToken = "";
    cookie = null; credentials = null; workbook = null; previewPayload = null;
  }
  // 1772: said, never swallowed. After a successful preview the run ends in SIGNOUT_FAILED (the ledger is already
  // printed); after a failed one the original error stands and its message adds that the sign-out failed too.
  if (signOutFailure) {
    const note = `The sign-out failed (${signOutFailure}): the Administrator session may still be active. Sign out from the dashboard.`;
    if (failure) { failure.message = `${failure.message} ${note}`; failure.signOutFailed = true; }
    else failure = new PreviewClientError("SIGNOUT_FAILED", note, 1);
  }
  if (failure) throw failure;
  return result;
}

export function readPrivateLine(label, { hidden = false, input = process.stdin, output = process.stderr } = {}) {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== "function") {
    fail("INTERACTIVE_TTY_REQUIRED", "Run this client in an interactive terminal; redirected credential input is refused.");
  }
  return new Promise((resolve, reject) => {
    let value = ""; const wasRaw = Boolean(input.isRaw);
    const cleanup = () => { input.off("data", onData); input.setRawMode(wasRaw); input.pause(); };
    const finish = () => { cleanup(); output.write("\n"); resolve(value); value = ""; };
    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === "\u0003") { cleanup(); output.write("\n"); reject(new PreviewClientError("CANCELLED", "Credential entry was cancelled.", 130)); return; }
        if (character === "\r" || character === "\n") { finish(); return; }
        if (character === "\u007f" || character === "\b") {
          if (value) { value = Array.from(value).slice(0, -1).join(""); if (!hidden) output.write("\b \b"); }
          continue;
        }
        if (character >= " " && character !== "\u007f") { value += character; if (!hidden) output.write(character); }
      }
    };
    output.write(label); input.setEncoding("utf8"); input.setRawMode(true); input.resume(); input.on("data", onData);
  });
}

export async function promptAdministratorCredentials() {
  const email = await readPrivateLine("Dashboard Administrator email (hidden): ", { hidden: true });
  const password = await readPrivateLine("Dashboard Administrator password (hidden): ", { hidden: true });
  return { email, password };
}

// Exactly one --workbook=, at most one --expected-people=<positive integer>, nothing else (no --apply).
// Exported so the argument contract is graded without a terminal; main() only wires it to the run.
export function parseClientArguments(args) {
  const usage = "Usage: node docs/uid1734-reconciliation-preview-client.mjs --workbook=<local-xlsx-path> [--expected-people=<N>]";
  const workbookArgs = args.filter((arg) => arg.startsWith("--workbook="));
  const expectedArgs = args.filter((arg) => arg.startsWith("--expected-people="));
  if (workbookArgs.length !== 1 || !workbookArgs[0].slice("--workbook=".length) || expectedArgs.length > 1
      || args.length !== workbookArgs.length + expectedArgs.length
      || (expectedArgs.length && !/^[1-9]\d{0,5}$/.test(expectedArgs[0].slice("--expected-people=".length)))) {
    fail("ARGUMENTS_INVALID", usage);
  }
  return { workbookPath: workbookArgs[0].slice("--workbook=".length),
    expectedPeople: expectedArgs.length ? Number(expectedArgs[0].slice("--expected-people=".length)) : null };
}

async function main() {
  const { workbookPath, expectedPeople } = parseClientArguments(process.argv.slice(2));
  await runReconciliationPreview({ origin: PRODUCTION_ORIGIN, workbookPath, credentialsProvider: promptAdministratorCredentials, expectedPeople });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    const safe = error instanceof PreviewClientError ? error : new PreviewClientError("CLIENT_FAILED", "The reconciliation preview client stopped safely.");
    process.stderr.write(`ERROR ${safe.code}: ${safe.message}\n`);
    process.exitCode = safe.exitCode;
  });
}
