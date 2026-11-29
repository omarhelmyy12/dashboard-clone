import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  ROLE_TEMPLATE_BY_KEY, TEMPLATE_LEGACY_ROLE, accountRoleTemplateKey, normalizePosition,
  resolveCapabilities, roleTemplateForPosition, securityRankForAccount, positionForTitle,
} from "../shared/company-role-model.mjs";

export const RECONCILIATION_VERSION = "uid1736-v2";
export const APPLY_CONFIRMATION = "UID1723-APPLY-v1";
export const RECONCILIATION_PREVIEW_TTL_MS = 5 * 60 * 1000;
const INVITE_ACTION = "dashboard-account-invitation";
const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const stableValue = (value) => Array.isArray(value) ? value.map(stableValue)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
    : value;
const digestObject = (value) => sha256(JSON.stringify(stableValue(value)));

export class AccountReconciliationError extends Error {
  constructor(code, message, status = 409, details = null) {
    super(message);
    this.name = "AccountReconciliationError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const reconciliationError = (code, message, status = 409, details = null) => {
  throw new AccountReconciliationError(code, message, status, details);
};

const text = (value) => String(value ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
export const normalizeEmail = (value) => text(value).toLowerCase();
const xmlDecode = (value) => String(value || "").replace(/&(?:#(\d+)|#x([0-9a-f]+)|amp|lt|gt|apos|quot);/gi, (whole, dec, hex) => {
  if (dec) return String.fromCodePoint(Number(dec));
  if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
  return ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&apos;": "'", "&quot;": "\"" })[whole.toLowerCase()] || whole;
});

function zipEntries(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("The roster workbook is not a readable XLSX ZIP package.");
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("The roster workbook central directory is malformed.");
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8").replace(/\\/g, "/");
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("The roster workbook local ZIP header is malformed.");
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(start, start + compressedSize);
    const value = method === 0 ? compressed : method === 8 ? zlib.inflateRawSync(compressed) : null;
    if (!value) throw new Error(`Unsupported XLSX compression method ${method}.`);
    // Two entries with one name: which one a reader sees depends on the reader. Refuse, never pick.
    if (entries.has(name)) reconciliationError("RECONCILIATION_WORKBOOK_UNREADABLE", `The package holds two entries named ${JSON.stringify(name)}.`, 400);
    entries.set(name, value);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

// XML allows whitespace around '=' in an attribute.
const attr = (source, name) => {
  const match = String(source).match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')`, "i"));
  return xmlDecode(match ? (match[1] ?? match[2] ?? "") : "");
};
// Cell text as a spreadsheet program shows it: CDATA sections taken literally, entities decoded, tags
// dropped, then the ST_Xstring escapes Excel writes for characters XML cannot carry (_x000D_ is a carriage
// return; _x005F_ escapes a literal underscore). Undecoded, "Active_x000D_" was not Active and
// "name@x.test_x000D_" became a different email — a duplicate account, measured.
const decodeXString = (value) => String(value).replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
const decodeText = (raw) => decodeXString(String(raw || "").split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
  .map((part) => (part.startsWith("<![CDATA[") ? part.slice(9, -3) : xmlDecode(part.replace(/<[^>]+>/g, "")))).join(""));
const columnIndex = (cellRef) => {
  const letters = String(cellRef || "").match(/^[A-Z]+/i)?.[0]?.toUpperCase() || "A";
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
};

// READING A ROSTER MUST NEVER RETURN LESS THAN THE FILE HOLDS WITHOUT SAYING SO. This reader sits under
// the one tool that changes people's access from a spreadsheet, and every way it used to lose data was
// silent: an absolute sheet path read as an empty sheet, a self-closing empty cell swallowed its
// neighbour's value, a workbook or shared-string part at a non-default path read as nothing, an
// out-of-range string reference became "". Measured: the operator's own sheet re-saved by openpyxl read
// as 0 people, no error, and planned as a clean no-op. So: parts are found the way the package declares
// them, and anything that cannot be resolved THROWS — an empty read is an error, not a result.
const unreadable = (message, details = null) => reconciliationError("RECONCILIATION_WORKBOOK_UNREADABLE", message, 400, details);
const ROSTER_LAST_COLUMN = 5;   // the roster is read from columns A–F (No., Name, Email, Title, Status, Department)

// OPC part names: an absolute target is rooted at the package; a relative one resolves against the
// directory of the part that owns the relationship. A target that escapes the package resolves to "".
function packagePartName(sourceDirectory, target) {
  const raw = String(target || "").replace(/\\/g, "/");
  if (!raw) return "";
  const resolved = path.posix.normalize(raw.startsWith("/") ? raw.slice(1) : path.posix.join(sourceDirectory, raw));
  return resolved.startsWith("../") || resolved === ".." ? "" : resolved;
}
function relationshipsOf(entries, partName) {
  const relsName = path.posix.join(path.posix.dirname(partName), "_rels", `${path.posix.basename(partName)}.rels`);
  const xml = entries.get(relsName)?.toString("utf8") || "";
  const sourceDirectory = path.posix.dirname(partName) === "." ? "" : path.posix.dirname(partName);
  return [...xml.matchAll(/<Relationship\b([^>]*?)\/?>/gi)].map((m) => ({
    id: attr(m[1], "Id"), type: attr(m[1], "Type"), mode: attr(m[1], "TargetMode"),
    part: attr(m[1], "TargetMode").toLowerCase() === "external" ? "" : packagePartName(sourceDirectory, attr(m[1], "Target")),
  }));
}
// Every XML element this reader walks can be written self-closing (<c r="A2" s="1"/>, <row r="9"/>,
// <si/>, <t/>). The old /<c\b([^>]*)>([\s\S]*?)<\/c>/ read "<c …/>" as an OPEN tag and swallowed the
// next cell's value into the empty cell's column. Each element pattern below accepts both forms.
// A namespace prefix (<x:row>, as the .NET OpenXML SDK writes) is the same element; open and close tags
// must carry the same prefix. Unrecognised, prefixed rows vanished from the read without a word.
const elements = (source, tag) => [...String(source || "").matchAll(new RegExp(`<((?:[A-Za-z_][\\w.-]*:)?)${tag}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/\\1${tag}\\s*>)`, "gi"))]
  .map((m) => ({ attrs: m[2] || "", body: m[3] ?? "" }));
// Visible text of a string item: every run's <t>, never the phonetic guide (<rPh>).
const visibleText = (body) => elements(String(body || "").replace(/<(?:[A-Za-z_][\w.-]*:)?rPh\b[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?rPh\s*>/gi, ""), "t").map((t) => decodeText(t.body)).join("");

export function parseRosterWorkbookBytes(workbookBytes) {
  if (!Buffer.isBuffer(workbookBytes) || workbookBytes.length === 0) {
    throw new Error("The roster workbook is empty or unreadable.");
  }
  const entries = zipEntries(workbookBytes);
  // The workbook part is whatever the package's root relationships declare (officeDocument). Hand-built
  // packages without _rels/.rels fall back to the conventional name — and a missing part is an error.
  const office = relationshipsOf(entries, "").find((rel) => /\/officeDocument$/i.test(rel.type));
  const workbookName = office ? office.part : "xl/workbook.xml";
  if (!workbookName || !entries.has(workbookName)) unreadable(`The workbook part ${JSON.stringify(workbookName)} is not in the package.`);
  const workbookRels = relationshipsOf(entries, workbookName);
  const workbookDirectory = path.posix.dirname(workbookName);

  const sharedRel = workbookRels.find((rel) => /\/sharedStrings$/i.test(rel.type));
  const sharedName = sharedRel ? sharedRel.part : path.posix.join(workbookDirectory, "sharedStrings.xml");
  if (sharedRel && !entries.has(sharedName)) unreadable(`The shared-strings part ${JSON.stringify(sharedName)} is declared but not in the package.`);
  const shared = entries.has(sharedName) ? elements(entries.get(sharedName).toString("utf8"), "si").map((si) => visibleText(si.body)) : null;

  const declaredSheets = elements(entries.get(workbookName).toString("utf8"), "sheet");
  if (!declaredSheets.length) unreadable("The workbook declares no sheets.");
  const sheets = [];
  for (const declared of declaredSheets) {
    const name = attr(declared.attrs, "name"); const rid = attr(declared.attrs, "r:id");
    const rel = workbookRels.find((row) => row.id === rid);
    if (!rel) unreadable(`Sheet ${JSON.stringify(name)} has no relationship ${JSON.stringify(rid)}.`, { sheet: name });
    if (!rel.part || !entries.has(rel.part)) unreadable(`Sheet ${JSON.stringify(name)} points to ${JSON.stringify(rel.part)}, which is not in the package.`, { sheet: name });
    const rows = []; const rowNumbers = [];
    const sheetXml = entries.get(rel.part).toString("utf8");
    const where = (rowNumber, column) => `Sheet ${JSON.stringify(name)} row ${rowNumber} column ${String.fromCharCode(65 + column)}`;
    elements(sheetXml, "row").forEach((rowElement, ordinal) => {
      const declaredNumber = Number(attr(rowElement.attrs, "r"));
      const rowNumber = Number.isSafeInteger(declaredNumber) && declaredNumber > 0 ? declaredNumber : ordinal + 1;
      const row = []; let nextColumn = 0;
      for (const cell of elements(rowElement.body, "c")) {
        // A cell without r= is the next column (ECMA-376), not column A: collapsing them into A dropped the
        // whole row as a label.
        const reference = attr(cell.attrs, "r");
        const index = reference ? columnIndex(reference) : nextColumn;
        nextColumn = index + 1;
        const type = attr(cell.attrs, "t");
        const vElement = elements(cell.body, "v")[0]; const v = vElement?.body ?? "";
        const readColumn = index <= ROSTER_LAST_COLUMN;
        // A formula whose value was never stored (openpyxl keeps the formula and drops the cached value on
        // save) has no value this reader can know. In a column the roster is read from, that is a refusal.
        if (readColumn && elements(cell.body, "f").length && type !== "inlineStr" && !decodeText(v).trim()) {
          unreadable(`${where(rowNumber, index)}: a formula with no stored value — open and save the file in Excel.`, { sheet: name, row: rowNumber });
        }
        if (readColumn && type === "e") unreadable(`${where(rowNumber, index)}: an error value (${decodeText(v)}).`, { sheet: name, row: rowNumber });
        if (type === "s") {
          const at = /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;   // an empty <v/> is not string 0
          if (!shared || !Number.isSafeInteger(at) || at < 0 || at >= shared.length) {
            unreadable(`Sheet ${JSON.stringify(name)} row ${rowNumber}: a shared-string reference cannot be resolved.`, { sheet: name, row: rowNumber });
          }
          row[index] = shared[at];
        } else if (type === "inlineStr") {
          row[index] = visibleText(elements(cell.body, "is")[0]?.body ?? "");
        } else {
          row[index] = decodeText(v);
        }
      }
      rows.push(Array.from({ length: row.length }, (_, column) => text(row[column])));
      rowNumbers.push(rowNumber);
    });
    // A merge running DOWN the columns a person is read from (Name, Email, Title, Status) shows one value
    // beside several people but stores it on the first row only — the rest read as blank. Refuse it.
    // Merges across a single row (titles, team labels) are layout and allowed.
    for (const merge of elements(sheetXml, "mergeCell")) {
      const [from, to = from] = attr(merge.attrs, "ref").split(":");
      const rowOf = (ref) => Number(String(ref).match(/\d+/)?.[0] || 0);
      const [c1, c2] = [columnIndex(from), columnIndex(to)].sort((a, b) => a - b);
      if (rowOf(to) > rowOf(from) && c1 <= 4 && c2 >= 1) {
        reconciliationError("RECONCILIATION_WORKBOOK_LAYOUT", `Sheet ${JSON.stringify(name)}: cells ${from}:${to} are merged down a roster column; unmerge them so every person carries their own value.`, 400, { sheet: name });
      }
    }
    sheets.push({ name, rows, rowNumbers });
  }
  return sheets;
}

export function parseRosterWorkbook(filePath) {
  return parseRosterWorkbookBytes(fs.readFileSync(filePath));
}

function companyKeyFromLabel(value) {
  return /benchmark/i.test(value) ? "benchmark" : /kozman/i.test(value) ? "kozman" : null;
}

// The columns this reader reads by position. A sheet must show this header before its people, or the
// sheet is refused: a shifted or foreign layout would otherwise be read column-by-column into nonsense.
const isRosterHeader = (row) => /^name$/i.test(text(row[1])) && /^e-?mail$/i.test(text(row[2]))
  && /^(title|position)$/i.test(text(row[3])) && /^status$/i.test(text(row[4]));

// Returns the people, the rows it did NOT take (each with its sheet, its real sheet row and why), and
// per-sheet counts. A sheet with its header and nobody Active is legitimate and counts 0 (operator
// decision, 2026-09-19). A sheet without the header, an Active person with no company to belong to, and a
// workbook with zero people are refusals — the counts make a partial read visible, the refusals make an
// empty or unattributable one impossible to mistake for success.
export function desiredRosterAccounts(sheets, companyIds) {
  const desired = []; const skipped = []; const perSheet = [];
  for (const sheet of sheets) {
    let sectionCompany = companyKeyFromLabel(sheet.name);
    // Every SECTION shows its own header: a second company section laid out a column to the right used to
    // be read under the first section's header, its people reported as not-active.
    let anyHeader = false; let headerInSection = false; let activeWithoutHeader = null;
    const counts = { sheet: sheet.name, rowsSeen: 0, people: 0, skipped: 0 };
    sheet.rows.forEach((row, index) => {
      const rowNumber = Number(sheet.rowNumbers?.[index]) || index + 1;
      if (!row.some((value) => text(value))) return;
      counts.rowsSeen += 1;
      const [, rawName, rawEmail, rawPosition, rawStatus, rawDepartment] = row;
      // WHAT A ROW IS and the LABEL it carries are read from the SAME roster columns. A person row carries
      // data in B–F; a section title / label lives in the title column A. Both windows stop at column F
      // (ROSTER_LAST_COLUMN): a stray note past it (column G, H, …) is layout, read by NEITHER test.
      // Reading LABELS from every column used to let a "benchmark" note in column H move a Kozman section,
      // and let a row whose only data sat past column F be dropped as a wordless note.
      const personRow = [rawName, rawEmail, rawPosition, rawStatus, rawDepartment].some((value) => text(value));
      if (!personRow) {
        const label = row.slice(0, ROSTER_LAST_COLUMN + 1).join(" ");   // A–F only, the same window the row test reads
        if (!text(label)) {
          // Not a person and nothing in the roster columns, yet the row is not blank (guarded above): its
          // data sits past column F. Surface it — a person the reader cannot place is refused, never dropped.
          reconciliationError("RECONCILIATION_WORKBOOK_LAYOUT", `Sheet ${JSON.stringify(sheet.name)} row ${rowNumber}: a row carries data only past the roster columns (A–F); move Name–Department into columns A–F.`, 400, { sheet: sheet.name, row: rowNumber });
        }
        if (/user accounts/i.test(label)) {
          sectionCompany = companyKeyFromLabel(label) || sectionCompany; headerInSection = false; return;
        }
        // A label naming a DIFFERENT company than the current section, without "User Accounts", would leave
        // the people below under the previous company — refuse it. A heading that names the SAME company
        // (e.g. "Kozman & Co. - Staff Roster 2026" on the Kozman sheet) moves no one and is benign.
        const namedCompany = companyKeyFromLabel(label);
        if (namedCompany && namedCompany !== sectionCompany) {
          reconciliationError("RECONCILIATION_WORKBOOK_LAYOUT", `Sheet ${JSON.stringify(sheet.name)} row ${rowNumber}: a label names a company but is not a "User Accounts" section title; the people below would keep the previous company.`, 400, { sheet: sheet.name, row: rowNumber });
        }
        return;   // team labels, notes, and titles that name the current company
      }
      if (isRosterHeader(row)) { anyHeader = true; headerInSection = true; return; }
      if (row.some((value) => /^name$/i.test(text(value))) && row.some((value) => /^status$/i.test(text(value)))) {
        reconciliationError("RECONCILIATION_WORKBOOK_LAYOUT", `Sheet ${JSON.stringify(sheet.name)} row ${rowNumber}: a header row does not match the roster columns (Name, Email, Title, Status in columns B–E).`, 400, { sheet: sheet.name, row: rowNumber });
      }
      const active = /^active$/i.test(text(rawStatus));
      if (!headerInSection) {
        if (active && activeWithoutHeader === null) activeWithoutHeader = rowNumber;   // judged once the sheet is read
        return;   // titles and notes above a header
      }
      const skip = (reason) => { skipped.push({ sheet: sheet.name, row: rowNumber, reason }); counts.skipped += 1; };
      if (!active) { skip(text(rawStatus) ? "not-active" : "no-status"); return; }
      const name = text(rawName); let email = normalizeEmail(rawEmail); let position = normalizePosition(rawPosition);
      if (!name) { skip("no-name"); return; }
      if (!email) { skip("no-email"); return; }
      if (!sectionCompany) {
        reconciliationError("RECONCILIATION_WORKBOOK_NO_COMPANY", `Sheet ${JSON.stringify(sheet.name)} row ${rowNumber}: an Active person belongs to no company section.`, 400, { sheet: sheet.name, row: rowNumber });
      }
      if (email.endsWith("@benchmark-consultancy")) email += ".com";
      if (/^sr\. executive - strategic partnerships(?:\s*& executive office)?$/i.test(position)) position = "Sr. Executive - Strategic Partnerships & Executive Office";
      const companyId = Number(companyIds?.[sectionCompany]);
      if (!Number.isSafeInteger(companyId) || companyId <= 0) throw new Error(`A stable company ID is required for ${sectionCompany}.`);
      let roleTemplateKey = roleTemplateForPosition(sectionCompany, position);
      if (!roleTemplateKey && /^(managing director|managing partner)/i.test(position)) roleTemplateKey = "company_ceo";
      if (!roleTemplateKey) throw new Error(`No canonical role template exists for ${sectionCompany} position ${JSON.stringify(position)}.`);
      desired.push({ companyKey: sectionCompany, companyId, name, email, position, department: text(rawDepartment), roleTemplateKey, rosterListed: true });
      counts.people += 1;
    });
    // No header anywhere names the real problem; a header with an Active person above it is a layout the
    // reader cannot trust (that person would otherwise be dropped without a word).
    if (!anyHeader) {
      reconciliationError("RECONCILIATION_WORKBOOK_NO_HEADER", `Sheet ${JSON.stringify(sheet.name)} has no roster header (Name, Email, Title, Status).`, 400, { sheet: sheet.name });
    }
    if (activeWithoutHeader !== null) {
      reconciliationError("RECONCILIATION_WORKBOOK_LAYOUT", `Sheet ${JSON.stringify(sheet.name)} row ${activeWithoutHeader}: an Active person appears above the roster header of their section.`, 400, { sheet: sheet.name, row: activeWithoutHeader });
    }
    perSheet.push(counts);
  }
  const readCounts = { people: desired.length, skipped: skipped.length, sheets: perSheet };
  if (!desired.length) {
    reconciliationError("RECONCILIATION_WORKBOOK_EMPTY", "The roster read zero people; nothing is previewed or applied.", 400, { readCounts });
  }
  return { desired, skipped, readCounts };
}

// The count every preview and apply asserts before it does anything. `expectedPeople`, when the operator
// supplies it, turns "the partial read is visible to whoever looks" into "the system checks the number".
export function assertRosterCount({ desired, readCounts = null, expectedPeople = null }) {
  if (!Array.isArray(desired) || !desired.length) {
    reconciliationError("RECONCILIATION_WORKBOOK_EMPTY", "The roster read zero people; nothing is previewed or applied.", 400, readCounts ? { readCounts } : null);
  }
  if (readCounts && (readCounts.people !== desired.length
      || readCounts.sheets?.reduce((n, sheet) => n + Number(sheet.people || 0), 0) !== desired.length)) {
    reconciliationError("RECONCILIATION_COUNTS_INCONSISTENT", "The roster counts do not add up to the people read.", 409, { readCounts });
  }
  if (expectedPeople !== null && expectedPeople !== undefined) {
    if (!Number.isSafeInteger(expectedPeople) || expectedPeople <= 0) {
      reconciliationError("RECONCILIATION_REQUEST_INVALID", "The expected number of people must be a positive whole number.", 400);
    }
    if (expectedPeople !== desired.length) {
      reconciliationError("RECONCILIATION_COUNT_MISMATCH", `The roster read ${desired.length} people; ${expectedPeople} were expected.`, 409, readCounts ? { readCounts } : null);
    }
  }
}

function isLegacyCompanyless(account) {
  return !Object.prototype.hasOwnProperty.call(account || {}, "companyId")
    || account?.companyId === null || account?.companyId === undefined || account?.companyId === 0;
}

// UID 1739 — EXPORTED so the runtime boundary can be asserted against this one.
// This predicate governs PROVISIONING and `isExactAdministrator()` governs RUNTIME. They encode the
// same idea — an identity that must not be silently bound to a single company — at two boundaries,
// and nothing tied them together, so a change to either would leave the other stating the opposite
// at the boundary nobody edited. They are deliberately NOT merged: provisioning must be WIDER (it
// also refuses stale 'administrator' template keys and position labels, which a migration must not
// silently bind), while runtime must be NARROWER (a forged label must never acquire cross-company
// read access). docs/uid1739-company-scope-matrix.mjs asserts the relationship that must hold:
// runtime implies provisioning, never the reverse.
export function isProtectedOperationalIdentity(account) {
  const legacyRoleLabel = String(account?.position || account?.role || "").trim().toLowerCase();
  return String(account?.roleKey || "").trim().toLowerCase() === "admin"
    || accountRoleTemplateKey(account) === "administrator"
    || legacyRoleLabel === "admin" || legacyRoleLabel === "administrator"
    || account?.operational === true || account?.protected === true || account?.protectedOperational === true;
}

// Role split: the position row the roster title names in the roster company, when that row exists and its
// template is the one the roster gives. Otherwise none, and the account resolves exactly as before the split.
function rosterPositionKey(row, roleRows = []) {
  const pos = positionForTitle(row?.companyKey, row?.position);
  if (!pos || pos.templateKey !== row?.roleTemplateKey) return null;
  return (Array.isArray(roleRows) ? roleRows : []).some((r) => r?.key === pos.key && r.positionOf && typeof r.positionOf === "object") ? pos.key : null;
}

function reviewState(account, roleRows = []) {
  return {
    name: account?.name ?? "", companyId: account?.companyId ?? null,
    position: account?.position ?? account?.role ?? "", role: account?.role ?? "",
    roleKey: account?.roleKey ?? "employee", roleTemplateKey: accountRoleTemplateKey(account),
    capabilityOverrides: account?.capabilityOverrides && typeof account.capabilityOverrides === "object"
      ? structuredClone(account.capabilityOverrides) : { allow: [], deny: [] },
    capabilities: [...resolveCapabilities(account, roleRows)].sort(),
    securityRank: securityRankForAccount(account), rosterListed: account?.rosterListed === true,
    positionKey: account?.positionKey ?? null,
  };
}

function reviewedAssignment(account, row, roleRows = []) {
  const persistedAfter = {
    name: row.name, companyId: row.companyId, position: row.position, role: row.position,
    roleKey: TEMPLATE_LEGACY_ROLE[row.roleTemplateKey] || "employee", roleTemplateKey: row.roleTemplateKey,
    capabilities: [], capabilityOverrides: { allow: [], deny: [] }, rosterListed: true,
    positionKey: rosterPositionKey(row, roleRows),
  };
  const afterAccount = { ...account, ...persistedAfter };
  return { persistedAfter, after: reviewState(afterAccount, roleRows) };
}

function validatePersistedIdentityGraph(existingAccounts) {
  const byIdentity = new Map(); const assignedByEmail = new Map();
  const legacyByEmail = new Map(); const invalidCompanyByEmail = new Map();
  const byStableId = new Map(); const conflicts = [];
  for (let index = 0; index < existingAccounts.length; index += 1) {
    const account = existingAccounts[index]; const stableId = account?.id;
    if (!Number.isSafeInteger(stableId) || stableId <= 0) {
      conflicts.push({ reason: "account-id-invalid", companyKeys: [], accountIds: [], accountIndexes: [index + 1] });
    } else {
      const idCandidates = byStableId.get(stableId) || []; idCandidates.push(account); byStableId.set(stableId, idCandidates);
    }
    const email = normalizeEmail(account?.email);
    if (isLegacyCompanyless(account)) {
      const candidates = legacyByEmail.get(email) || []; candidates.push(account); legacyByEmail.set(email, candidates);
      continue;
    }
    const companyId = Number(account.companyId);
    if (!Number.isSafeInteger(companyId) || companyId <= 0) {
      const candidates = invalidCompanyByEmail.get(email) || []; candidates.push(account); invalidCompanyByEmail.set(email, candidates);
      continue;
    }
    const key = `${companyId}:${email}`; const identityCandidates = byIdentity.get(key) || [];
    identityCandidates.push(account); byIdentity.set(key, identityCandidates);
    const emailCandidates = assignedByEmail.get(email) || [];
    emailCandidates.push(account); assignedByEmail.set(email, emailCandidates);
  }

  for (const [stableId, candidates] of byStableId) {
    if (candidates.length > 1) conflicts.push({ reason: "account-id-duplicate", companyKeys: [],
      accountIds: [stableId], accountCount: candidates.length });
  }
  for (const candidates of invalidCompanyByEmail.values()) {
    conflicts.push({ reason: "account-company-state-invalid", companyKeys: [],
      accountIds: candidates.map((item) => Number(item.id)).filter(Number.isSafeInteger).sort((a, b) => a - b) });
  }
  for (const [email, legacyCandidates] of legacyByEmail) {
    if (legacyCandidates.length > 1) conflicts.push({ reason: "legacy-email-ambiguous", companyKeys: [],
      accountIds: legacyCandidates.map((item) => Number(item.id)).filter(Number.isSafeInteger).sort((a, b) => a - b) });
    const assignedCandidates = assignedByEmail.get(email) || [];
    if (assignedCandidates.length && legacyCandidates.length) {
      conflicts.push({ reason: "target-and-legacy-email-collision", companyKeys: [],
        accountIds: [...assignedCandidates, ...legacyCandidates].map((item) => Number(item.id))
          .filter(Number.isSafeInteger).sort((a, b) => a - b) });
    }
  }
  for (const [key, candidates] of byIdentity) {
    if (candidates.length <= 1) continue;
    conflicts.push({ reason: "target-company-email-ambiguous", companyKeys: [],
      accountIds: candidates.map((item) => Number(item.id)).filter(Number.isSafeInteger).sort((a, b) => a - b) });
  }

  return { byIdentity, legacyByEmail, conflicts };
}

function identityConflictPlan(existing, desiredCount, conflicts) {
  const normalized = conflicts.map((item) => ({ ...item,
    companyKeys: [...new Set(item.companyKeys || [])].sort(),
    accountIds: [...new Set(item.accountIds || [])].sort((a, b) => a - b),
  }));
  const unique = [...new Map(normalized.map((item) => [JSON.stringify(item), item])).values()]
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return { version: RECONCILIATION_VERSION, desiredCount, matchedCount: 0,
    changedCount: 0, unchangedCount: 0, missingCount: 0, legacyMigrationCount: 0,
    conflictCount: unique.length, matched: [], changed: [], unchanged: [], missing: [],
    legacyMigrations: [], conflicts: unique,
    unlisted: existing.map((account) => ({ id: account.id, companyId: account.companyId ?? null, preserved: true })) };
}

export function reconcileAccounts(existingAccounts, desiredAccounts, { roleRows = [] } = {}) {
  const existing = Array.isArray(existingAccounts) ? existingAccounts : [];
  const desired = Array.isArray(desiredAccounts) ? desiredAccounts : [];
  // Persisted identities are validated as a complete graph before workbook membership influences
  // matching or any actionable preview state can be created.
  const graph = validatePersistedIdentityGraph(existing);
  if (graph.conflicts.length) return identityConflictPlan(existing, desired.length, graph.conflicts);
  const { byIdentity, legacyByEmail } = graph; const conflicts = [];

  const desiredCompaniesByEmail = new Map(); const desiredRowsByEmail = new Map();
  for (const row of desired) {
    const email = normalizeEmail(row.email); const companies = desiredCompaniesByEmail.get(email) || new Set();
    companies.add(Number(row.companyId)); desiredCompaniesByEmail.set(email, companies);
    const rows = desiredRowsByEmail.get(email) || []; rows.push(row); desiredRowsByEmail.set(email, rows);
  }

  for (const [email, rows] of desiredRowsByEmail) {
    const targetCompanies = desiredCompaniesByEmail.get(email) || new Set();
    if (rows.length > 1) conflicts.push({ reason: targetCompanies.size > 1 ? "workbook-email-ambiguous" : "workbook-email-duplicate",
      companyKeys: rows.map((item) => item.companyKey).filter((value, index, values) => values.indexOf(value) === index).sort(),
      accountIds: [] });
    for (const row of rows) {
      const key = `${row.companyId}:${email}`; const exactCandidates = byIdentity.get(key) || [];
      const legacyCandidates = legacyByEmail.get(email) || [];
      if (!exactCandidates.length && legacyCandidates.length === 1 && isProtectedOperationalIdentity(legacyCandidates[0])) {
        conflicts.push({ reason: "protected-operational-identity", companyKeys: [row.companyKey],
          accountIds: [Number(legacyCandidates[0].id)] });
      }
    }
  }

  if (conflicts.length) return identityConflictPlan(existing, desired.length, conflicts);

  const matched = []; const changed = []; const unchanged = []; const missing = [];
  const legacyMigrations = []; const matchedIds = new Set();
  for (const row of desired) {
    const email = normalizeEmail(row.email); const key = `${row.companyId}:${email}`;
    const exactCandidates = byIdentity.get(key) || [];
    const exact = exactCandidates[0];
    if (exact) {
      const { persistedAfter, after } = reviewedAssignment(exact, row, roleRows); const before = reviewState(exact, roleRows);
      const item = { id: exact.id, identity: key, companyKey: row.companyKey, classification: "exact-company-email-match",
        before, after, persistedAfter, changed: JSON.stringify(before) !== JSON.stringify(after) };
      matched.push(item); matchedIds.add(Number(exact.id)); (item.changed ? changed : unchanged).push(item);
      continue;
    }
    const legacyCandidates = legacyByEmail.get(email) || [];
    const legacy = legacyCandidates[0];
    if (!legacy) { missing.push(row); continue; }
    const { persistedAfter, after } = reviewedAssignment(legacy, row, roleRows); const before = reviewState(legacy, roleRows);
    const item = { id: legacy.id, identity: key, priorIdentity: `0:${email}`, companyKey: row.companyKey,
      classification: "legacy-company-migration", before, after, persistedAfter, changed: true };
    matched.push(item); changed.push(item); legacyMigrations.push(item); matchedIds.add(Number(legacy.id));
  }

  const unlisted = existing.filter((account) => !matchedIds.has(Number(account.id)))
    .map((account) => ({ id: account.id, companyId: account.companyId ?? null, preserved: true }));
  return { version: RECONCILIATION_VERSION, desiredCount: desired.length, matchedCount: matched.length,
    changedCount: changed.length, unchangedCount: unchanged.length, missingCount: missing.length,
    legacyMigrationCount: legacyMigrations.length, conflictCount: 0,
    matched, changed, unchanged, missing, legacyMigrations, conflicts: [], unlisted };
}

function writeAtomic(filePath, value, fsApi = fs) {
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    fsApi.mkdirSync(path.dirname(filePath), { recursive: true });
    fsApi.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
    fsApi.renameSync(tmp, filePath);
  } catch (error) {
    try { if (fsApi.existsSync(tmp)) fsApi.unlinkSync(tmp); } catch (_) {}
    throw error;
  }
}

function accountSessionSnapshots(sessionDir, accountIds, fsApi = fs) {
  const snapshots = new Map();
  if (!sessionDir) return snapshots;
  const absolute = path.resolve(sessionDir);
  if (!fsApi.existsSync(absolute)) return snapshots;
  for (const name of fsApi.readdirSync(absolute)) {
    if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
    const filePath = path.join(absolute, name);
    const bytes = fsApi.readFileSync(filePath); const session = JSON.parse(bytes.toString("utf8"));
    if (accountIds.has(Number(session?.accountId))) snapshots.set(filePath, bytes);
  }
  return snapshots;
}

function invalidateAccountSessions(snapshots, fsApi = fs) {
  for (const filePath of snapshots.keys()) fsApi.unlinkSync(filePath);
  return snapshots.size;
}

function restoreAccountSessions(snapshots, fsApi = fs) {
  for (const [filePath, bytes] of snapshots) {
    fsApi.mkdirSync(path.dirname(filePath), { recursive: true });
    fsApi.writeFileSync(filePath, bytes);
  }
}

function readBytes(filePath, fsApi) { return fsApi.existsSync(filePath) ? fsApi.readFileSync(filePath) : Buffer.from(""); }
function previewPathFor(accountsPath, previewPath) {
  return previewPath || path.join(path.dirname(accountsPath), ".uid1723-reconciliation-previews.json");
}
// ACCOUNT IDS ARE NEVER REISSUED. The next id used to be "one past the highest id among the accounts that
// still exist", which hands a departed member's id — and with it their audit history and anything
// addressed to that id — to the next person invited after the highest-numbered account is deleted and the
// server restarts. The high-water mark is persisted beside the accounts and only ever rises. Both this
// module and the server read it, so a plan made here cannot collide with an id the server has issued.
function sequencePathFor(accountsPath) {
  return path.join(path.dirname(accountsPath), "account-sequence.json");
}
function readAccountHighWater(accountsPath, fsApi) {
  try {
    const value = JSON.parse(fsApi.readFileSync(sequencePathFor(accountsPath), "utf8"));
    const high = Number(value?.highWater);
    return Number.isSafeInteger(high) && high > 0 ? high : 0;
  } catch { return 0; }
}
function readPreviewLedger(filePath, fsApi) {
  if (!fsApi.existsSync(filePath)) return [];
  const value = JSON.parse(fsApi.readFileSync(filePath, "utf8"));
  if (!Array.isArray(value)) throw new Error("The reconciliation preview ledger is invalid.");
  return value;
}
function executionPlan(accounts, desired, skipped = [], roleRows = [], highWater = 0) {
  const plan = reconcileAccounts(accounts, desired, { roleRows });
  // The floor is the persisted high-water mark, so a deleted top id is never handed out a second time.
  let seq = Math.max(accounts.reduce((n, row) => Math.max(n, Number(row.id) || 0), 0), Number(highWater) || 0);
  const created = plan.missing.map((row) => ({ id: ++seq, companyId: row.companyId, roleTemplateKey: row.roleTemplateKey,
    positionKey: rosterPositionKey(row, roleRows), identity: `${row.companyId}:${normalizeEmail(row.email)}` }));
  const orderedOperations = [
    ...plan.changed.map(({ id, identity, classification, before, after, persistedAfter }) => ({
      type: classification === "legacy-company-migration" ? "legacy-company-migration" : "change",
      id, identity, classification, before, after, persistedAfter,
    })),
    ...created.map((row) => ({ type: "create", ...row })),
  ];
  return { ...plan, created, orderedOperations, planHash: digestObject({ version: RECONCILIATION_VERSION,
    matched: plan.matched.map(({ id, identity, before, after, changed }) => ({ id, identity, before, after, changed })),
    changedIds: plan.changed.map(({ id }) => id), unchangedIds: plan.unchanged.map(({ id }) => id),
    legacyMigrations: plan.legacyMigrations.map(({ id, identity, before, after, persistedAfter }) => ({ id, identity, before, after, persistedAfter })),
    conflicts: plan.conflicts, created, skipped: stableValue(skipped), unlisted: plan.unlisted, orderedOperations }) };
}

function requireAuthenticatedAccountId(value) {
  const accountId = Number(value);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    reconciliationError("RECONCILIATION_AUTHENTICATED_ADMIN_REQUIRED",
      "An authenticated Administrator account is required for reconciliation.", 403);
  }
  return accountId;
}

export function createAccountReconciliationPreview({ accountsPath, rolesPath, desired, sourceHash,
  skipped = [], readCounts = null, expectedPeople = null, authenticatedAccountId, previewPath = null, nowMs = () => Date.now(), fsApi = fs }) {
  const operatorAccountId = requireAuthenticatedAccountId(authenticatedAccountId);
  if (!/^[a-f0-9]{64}$/i.test(String(sourceHash || ""))) {
    reconciliationError("RECONCILIATION_SOURCE_INVALID", "An exact source-workbook SHA-256 is required.", 400);
  }
  const accountBytes = readBytes(accountsPath, fsApi); const roleBytes = readBytes(rolesPath, fsApi);
  const accounts = accountBytes.length ? JSON.parse(accountBytes.toString("utf8")) : [];
  const roleRows = roleBytes.length ? JSON.parse(roleBytes.toString("utf8")) : [];
  const plan = executionPlan(accounts, desired, skipped, roleRows, readAccountHighWater(accountsPath, fsApi));
  if (plan.conflictCount) reconciliationError("RECONCILIATION_IDENTITY_CONFLICT",
    "The persisted account identity graph contains a conflict.", 409, { conflicts: plan.conflicts });
  // The count is asserted before any token is issued or the ledger written. Identity-graph conflicts are
  // reported first because they block every workbook; an empty or miscounted read blocks this one.
  assertRosterCount({ desired, readCounts, expectedPeople });
  const token = crypto.randomBytes(32).toString("base64url"); const issued = Number(nowMs());
  const ledgerPath = previewPathFor(accountsPath, previewPath); const ledger = readPreviewLedger(ledgerPath, fsApi);
  ledger.push({ tokenHash: sha256(token), operatorAccountId, sourceHash: String(sourceHash).toLowerCase(),
    accountHash: sha256(accountBytes), roleHash: sha256(roleBytes), planHash: plan.planHash,
    readCountsHash: readCounts ? digestObject(readCounts) : null, expectedPeople: expectedPeople ?? null,
    issuedAt: new Date(issued).toISOString(), expiresAt: new Date(issued + RECONCILIATION_PREVIEW_TTL_MS).toISOString(), usedAt: null });
  writeAtomic(ledgerPath, ledger, fsApi);
  return { previewToken: token, previewExpiresAt: ledger.at(-1).expiresAt, previewPath: ledgerPath, plan };
}

export function applyAccountReconciliation({ accountsPath, rolesPath, auditPath, sessionDir = null, desired,
  sourceHash, skipped = [], readCounts = null, expectedPeople = null, previewToken, previewPath = null, authenticatedAccountId,
  now = () => new Date().toISOString(), nowMs = () => Date.now(), fsApi = fs }) {
  const operatorAccountId = requireAuthenticatedAccountId(authenticatedAccountId);
  assertRosterCount({ desired, readCounts, expectedPeople });   // before any store is read or written
  if (typeof previewToken !== "string" || !previewToken) {
    reconciliationError("RECONCILIATION_PREVIEW_REQUIRED", "A server-issued reconciliation preview token is required.", 400);
  }
  const ledgerPath = previewPathFor(accountsPath, previewPath); const ledgerOriginal = readBytes(ledgerPath, fsApi);
  const ledger = readPreviewLedger(ledgerPath, fsApi); const preview = ledger.find((row) => row.tokenHash === sha256(previewToken));
  if (!preview || preview.usedAt) reconciliationError("RECONCILIATION_PREVIEW_INVALID", "The reconciliation preview token is unknown or already used.");
  if (Date.parse(preview.expiresAt || "") <= Number(nowMs())) reconciliationError("RECONCILIATION_PREVIEW_EXPIRED", "The reconciliation preview token has expired.");
  if (preview.operatorAccountId !== operatorAccountId) {
    reconciliationError("RECONCILIATION_PREVIEW_OPERATOR_MISMATCH", "The reconciliation preview belongs to another Administrator.", 403);
  }
  if (preview.sourceHash !== String(sourceHash || "").toLowerCase()) {
    reconciliationError("RECONCILIATION_SOURCE_CHANGED", "The reconciliation source workbook changed after preview.");
  }
  // The same bytes should read the same way — asserted, not assumed: a reader change between preview and
  // apply, or a preview recorded by an older reader, must not apply counts nobody reviewed.
  if ((preview.readCountsHash ?? null) !== (readCounts ? digestObject(readCounts) : null)) {
    reconciliationError("RECONCILIATION_COUNTS_CHANGED", "The roster counts differ from the ones the preview recorded; run a fresh preview.", 409, readCounts ? { readCounts } : null);
  }
  // The expected count the operator stated at preview is the one apply must state: an apply that drops or
  // changes it would apply a count nobody checked against the operator's number.
  if ((preview.expectedPeople ?? null) !== (expectedPeople ?? null)) {
    reconciliationError("RECONCILIATION_EXPECTED_CHANGED", "The expected number of people differs from the one the preview checked; run a fresh preview.", 409);
  }
  const originals = new Map([accountsPath, rolesPath, auditPath].map((p) => [p, readBytes(p, fsApi)]));
  const accounts = originals.get(accountsPath).length ? JSON.parse(originals.get(accountsPath).toString("utf8")) : [];
  const roleRows = originals.get(rolesPath).length ? JSON.parse(originals.get(rolesPath).toString("utf8")) : [];
  const audit = originals.get(auditPath).length ? JSON.parse(originals.get(auditPath).toString("utf8")) : [];
  const plan = executionPlan(accounts, desired, skipped, roleRows, readAccountHighWater(accountsPath, fsApi));
  if (plan.conflictCount) reconciliationError("RECONCILIATION_IDENTITY_CONFLICT",
    "The persisted account identity graph contains a conflict.", 409, { conflicts: plan.conflicts });
  if (sha256(originals.get(accountsPath)) !== preview.accountHash) reconciliationError("RECONCILIATION_ACCOUNT_STATE_CHANGED", "The account store changed after preview.");
  if (sha256(originals.get(rolesPath)) !== preview.roleHash) reconciliationError("RECONCILIATION_ROLE_STATE_CHANGED", "The role store changed after preview.");
  if (plan.planHash !== preview.planHash) reconciliationError("RECONCILIATION_PLAN_CHANGED", "The reconciliation operation plan changed after preview.");
  const next = accounts.map((row) => structuredClone(row));
  for (const change of plan.changed) {
    const target = next.find((row) => Number(row.id) === Number(change.id));
    // THE RENAME CLOCK MOVES HERE TOO. The audit log's and the notification tray's name fallbacks are
    // bounded by nameChangedAt, and a reconciled rename left it untouched — so an account renamed by this
    // path read the previous holder's legacy rows with a withheld count of zero. Stamped at APPLY rather
    // than in the plan on purpose: the plan is hashed and compared between preview and apply, and a
    // timestamp inside it would make that hash differ from itself.
    const renamed = Object.prototype.hasOwnProperty.call(change.persistedAfter, "name")
      && String(change.persistedAfter.name ?? "") !== String(target.name ?? "");
    Object.assign(target, change.persistedAfter);
    if (renamed) target.nameChangedAt = now();
  }
  const created = [];
  for (let index = 0; index < plan.missing.length; index += 1) {
    const source = plan.missing[index]; const planned = plan.created[index]; const issued = Number(nowMs());
    const token = crypto.randomBytes(32).toString("base64url");
    const row = { id: planned.id, name: source.name, email: normalizeEmail(source.email), role: source.position, position: source.position,
      roleKey: TEMPLATE_LEGACY_ROLE[source.roleTemplateKey] || "employee", roleTemplateKey: source.roleTemplateKey, companyId: source.companyId,
      positionKey: planned.positionKey ?? null,
      capabilityOverrides: { allow: [], deny: [] }, rosterListed: true, allowedPages: null, clientId: null,
      portalCategories: null, status: "invited", inviteTokenHash: sha256(token), inviteTokenAction: INVITE_ACTION,
      inviteIssuedAt: new Date(issued).toISOString(), inviteExpiresAt: new Date(issued + INVITE_TTL_MS).toISOString(), inviteUsedAt: null,
      passwordHash: null, createdAt: now(), nameChangedAt: now(), invitedBy: "UID1723 reconciliation" };
    next.push(row); created.push({ id: row.id, companyId: row.companyId, roleTemplateKey: row.roleTemplateKey });
  }
  const changedIds = plan.changed.map((row) => row.id); const mutates = changedIds.length > 0 || created.length > 0;
  const event = mutates ? { id: audit.reduce((n, row) => Math.max(n, Number(row.id) || 0), 0) + 1, at: now(), category: "security",
    actor: String(operatorAccountId), message: `applied ${RECONCILIATION_VERSION}: ${plan.legacyMigrationCount} legacy migrated, ${changedIds.length - plan.legacyMigrationCount} updated, ${created.length} created, ${plan.unchangedCount} unchanged`,
    facts: { reconciliationVersion: RECONCILIATION_VERSION,
      legacyCompanyMigrations: plan.legacyMigrations.map(({ id, before, after }) => ({ id, before, after })),
      accountChanges: plan.changed.map(({ id, classification, before, after }) => ({ id, classification, before, after })), created,
      unchangedIds: plan.unchanged.map((row) => row.id), unlistedIds: plan.unlisted.map((row) => row.id) } } : null;
  let invalidatedSessions = 0;
  const sessionOriginals = accountSessionSnapshots(sessionDir, new Set(changedIds.map(Number)), fsApi);
  // The created ids raise the persisted mark inside the same transaction as the accounts they belong to.
  const sequencePath = sequencePathFor(accountsPath);
  const sequenceOriginal = readBytes(sequencePath, fsApi);
  const nextHighWater = Math.max(readAccountHighWater(accountsPath, fsApi),
    next.reduce((n, row) => Math.max(n, Number(row.id) || 0), 0));
  try {
    if (mutates) {
      writeAtomic(accountsPath, next, fsApi); writeAtomic(auditPath, [...audit, event], fsApi);
      writeAtomic(sequencePath, { highWater: nextHighWater }, fsApi);
    }
    preview.usedAt = now();
    writeAtomic(ledgerPath, ledger, fsApi);
    if (changedIds.length) invalidatedSessions = invalidateAccountSessions(sessionOriginals, fsApi);
  } catch (error) {
    for (const [filePath, bytes] of [...originals, [sequencePath, sequenceOriginal]]) {
      try { if (!bytes.length) { if (fsApi.existsSync(filePath)) fsApi.unlinkSync(filePath); } else fsApi.writeFileSync(filePath, bytes); } catch (_) {}
    }
    try { if (!ledgerOriginal.length) { if (fsApi.existsSync(ledgerPath)) fsApi.unlinkSync(ledgerPath); } else fsApi.writeFileSync(ledgerPath, ledgerOriginal); } catch (_) {}
    try { restoreAccountSessions(sessionOriginals, fsApi); } catch (_) {}
    throw error;
  }
  return { ...plan, created, changedIds, unchangedIds: plan.unchanged.map((row) => row.id),
    invalidatedSessions, invitationsCreated: created.length, replaySafe: true };
}
