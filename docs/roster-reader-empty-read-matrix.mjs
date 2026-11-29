#!/usr/bin/env node
// Roster-reader round (P1, 2026-09-19) — an empty read is an error, not a result.
//
// Every row imports the SHIPPED code from --subject (default: this checkout) and never re-implements it:
// the reader and roster read from server/company-account-reconciliation.mjs, the preview/apply functions,
// the real server booted from that tree for the route rows, and the shipped preview client.
//
// Row kinds:
//   DEFECT — names a way the reader lost people or applied an unchecked count. Must FAIL on the base
//            (d61aac2) and PASS on the fix. Run with --subject <base worktree> to see it fail.
//   TWIN   — the acceptance twin of a refusal: the correct case must NOT be refused. A guard that rejects
//            everything passes every refusal row that checks only THAT it refused; the twins are what catch it
//            (operator, 2026-09-19). Rows that check a refusal's specific code can also go red under it.
//            Twins of NEW behaviour (per-sheet counts, expectedPeople) cannot pass on the base.
//   REGRESSION — must hold on the base AND the fix (e.g. the schema stays exact; --apply stays refused).
//
// Synthetic identities only (@uid-reader.test). Usage:
//   node docs/roster-reader-empty-read-matrix.mjs [--subject <root>] [--json <out.json>] [--skip-http]
// Exit: 0 every row passed · 1 a row failed · 2 could not look (harness could not run a section)
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] ?? true) : null; };
const SUBJECT = path.resolve(flag("--subject") || path.join(HERE, ".."));
const JSON_OUT = flag("--json");
const SKIP_HTTP = argv.includes("--skip-http");
const rec = await import(pathToFileURL(path.join(SUBJECT, "server/company-account-reconciliation.mjs")).href);
const client = await import(pathToFileURL(path.join(SUBJECT, "docs/uid1734-reconciliation-preview-client.mjs")).href);
const COMPANY_IDS = { kozman: 101, benchmark: 202 };
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "roster-reader-"));
const results = [];

async function row(id, kind, label, fn) {
  let ok = false; let detail = "";
  try { const out = await fn(); ok = out === true || out?.ok === true; detail = out?.detail ?? (ok ? "" : JSON.stringify(out)); }
  catch (error) { ok = false; detail = `threw ${error?.code || ""} ${error?.message || error}`.trim(); }
  results.push({ id, kind, label, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} [${kind}] ${label}${detail ? ` — ${String(detail).slice(0, 300)}` : ""}`);
}
const expectThrow = (fn, code) => {
  try { const value = fn(); return { ok: false, detail: `no refusal; returned ${JSON.stringify(summary(value)).slice(0, 200)}` }; }
  catch (error) { return error?.code === code ? { ok: true, detail: `${code}` } : { ok: false, detail: `threw ${error?.code || "(no code)"}: ${error?.message}` }; }
};
const summary = (value) => value && typeof value === "object"
  ? { people: value.desired?.length, skipped: value.skipped, token: Boolean(value.previewToken), readCounts: value.readCounts } : value;

// ---------- synthetic XLSX packages (hand-built XML, so each row controls exactly one variable) ----------
const crc32 = (buffer) => { let crc = 0xffffffff; for (const byte of buffer) { crc ^= byte; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; };
function zip(entries) {   // an object, or an array of [name, bytes] pairs (which may repeat a name)
  const list = Array.isArray(entries) ? entries : Object.entries(entries);
  const locals = []; const central = []; let offset = 0;
  for (const [name, value] of list) {
    const nameBytes = Buffer.from(name); const bytes = Buffer.from(value); const crc = crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    locals.push(Buffer.concat([local, nameBytes, bytes]));
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(bytes.length, 20); directory.writeUInt32LE(bytes.length, 24);
    directory.writeUInt16LE(nameBytes.length, 28); directory.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([directory, nameBytes]));
    offset += local.length + nameBytes.length + bytes.length;
  }
  const body = Buffer.concat(locals); const directory = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, directory, end]);
}
const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const col = (index) => String.fromCharCode(65 + index);
const inline = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${esc(value)}</t></is></c>`;
const rowXml = (number, values) => `<row r="${number}">${values.map((value, i) => (value === null ? "" : inline(`${col(i)}${number}`, value))).join("")}</row>`;
const sheetXml = (rows) => `<worksheet><sheetData>${rows.map((values, i) => rowXml(i + 1, values)).join("")}</sheetData></worksheet>`;
const HEADER = ["No.", "Name", "Email", "Title", "Status", "Department"];
const person = (n, name, email, title, status = "Active", dept = "Tax") => [String(n), name, email, title, status, dept];
const KOZMAN_ROWS = [HEADER,
  person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager"),
  person(2, "Synthetic Reader Two", "reader.two@uid-reader.test", "Tax Associate"),
  person(3, "Synthetic Vacancy", "", "Tax Associate", "Not active")];
const BENCHMARK_ROWS = [HEADER, person(1, "Synthetic Reader Three", "reader.three@uid-reader.test", "Accountant", "Active", "Accounting")];
// pkg(): sheets = [{ name, xml | omit }]; targets absolute or relative; optional root rels / workbook path / shared strings.
function pkg({ sheets, absolute = false, workbookPath = "xl/workbook.xml", rootRels = false, extra = {}, extraWorkbookRels = "" }) {
  const wbDir = path.posix.dirname(workbookPath);
  const entries = {};
  if (rootRels) entries["_rels/.rels"] = `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${rootRels === "absolute" ? "/" : ""}${workbookPath}"/></Relationships>`;
  entries[workbookPath] = `<workbook><sheets>${sheets.map((sheet, i) => `<sheet name="${esc(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  entries[`${wbDir}/_rels/${path.posix.basename(workbookPath)}.rels`] = `<Relationships>${sheets.map((sheet, i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${absolute ? `/${wbDir}/` : ""}worksheets/sheet${i + 1}.xml"/>`).join("")}${extraWorkbookRels}</Relationships>`;
  sheets.forEach((sheet, i) => { if (!sheet.omit) entries[`${wbDir}/worksheets/sheet${i + 1}.xml`] = sheet.xml ?? sheetXml(sheet.rows); });
  return zip({ ...entries, ...extra });
}
const TWO_SHEETS = [{ name: "Kozman & Co", rows: KOZMAN_ROWS }, { name: "Benchmark Consultancy", rows: BENCHMARK_ROWS }];
const read = (bytes) => rec.desiredRosterAccounts(rec.parseRosterWorkbookBytes(bytes), COMPANY_IDS);
const people = (bytes) => read(bytes).desired.map((d) => d.name).sort();
const THREE = ["Synthetic Reader One", "Synthetic Reader Three", "Synthetic Reader Two"];
const same = (a, b) => { try { assert.deepEqual(a, b); return true; } catch { return false; } };

console.log(`subject: ${SUBJECT}`);

// ======================================= READER ===========================================================
const OPENPYXL = fs.readFileSync(path.join(HERE, "fixtures/roster-reader-openpyxl.xlsx"));
await row("P1", "DEFECT", "REPRODUCTION: an openpyxl-written roster (absolute sheet paths) reads every person, not zero",
  () => { const got = people(OPENPYXL); return { ok: same(got, THREE), detail: `people read: ${got.length}` }; });
await row("P1b", "DEFECT", "absolute sheet paths in a hand-built package read every person",
  () => { const got = people(pkg({ sheets: TWO_SHEETS, absolute: true })); return { ok: same(got, THREE), detail: `people read: ${got.length}` }; });
await row("P1t", "TWIN", "relative sheet paths (the Excel shape) still read every person",
  () => { const got = people(pkg({ sheets: TWO_SHEETS })); return { ok: same(got, THREE), detail: `people read: ${got.length}` }; });

const selfClosing = `<worksheet><sheetData>${rowXml(1, HEADER)}<row r="2"><c r="A2" s="1"/>${inline("B2", "Synthetic Reader One")}${inline("C2", "reader.one@uid-reader.test")}${inline("D2", "Tax Manager")}${inline("E2", "Active")}${inline("F2", "Tax")}</row></sheetData></worksheet>`;
await row("P2", "DEFECT", "an empty formatted cell (<c …/>) before valued cells does not swallow the next value — the person is read",
  () => { const got = read(pkg({ sheets: [{ name: "Kozman & Co", xml: selfClosing }] })); const cells = rec.parseRosterWorkbookBytes(pkg({ sheets: [{ name: "Kozman & Co", xml: selfClosing }] }))[0].rows[1];
    return { ok: got.desired.length === 1 && cells[0] === "" && cells[1] === "Synthetic Reader One", detail: `row 2 read as ${JSON.stringify(cells)}; people ${got.desired.length}` }; });
const selfClosingRow = `<worksheet><sheetData>${rowXml(1, HEADER)}<row r="2" spans="1:6"/>${rowXml(3, person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager"))}</sheetData></worksheet>`;
await row("P2b", "DEFECT", "an empty self-closing row (<row …/>) keeps later rows at their own sheet row numbers",
  () => { const sheets = rec.parseRosterWorkbookBytes(pkg({ sheets: [{ name: "Kozman & Co", xml: selfClosingRow }] }));
    const at = sheets[0].rowNumbers?.[sheets[0].rows.findIndex((r) => r[1] === "Synthetic Reader One")];
    return { ok: at === 3, detail: `person found at sheet row ${at}` }; });

const sharedPkg = (items, cellIndex, { declare = true, partName = "xl/strings/shared.xml", omitPart = false } = {}) => {
  const rows = `<worksheet><sheetData>${rowXml(1, HEADER)}<row r="2">${inline("A2", "1")}<c r="B2" t="s"><v>${cellIndex}</v></c>${inline("C2", "reader.one@uid-reader.test")}${inline("D2", "Tax Manager")}${inline("E2", "Active")}${inline("F2", "Tax")}</row></sheetData></worksheet>`;
  const rel = declare ? `<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="${partName.replace(/^xl\//, "")}"/>` : "";
  return pkg({ sheets: [{ name: "Kozman & Co", xml: rows }], extraWorkbookRels: rel,
    extra: omitPart ? {} : { [partName]: `<sst>${items.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>` } });
};
await row("P3", "DEFECT", "shared strings at a declared non-default path are read (the name is not silently blank)",
  () => { const got = read(sharedPkg(["Synthetic Reader One"], 0)); return { ok: got.desired[0]?.name === "Synthetic Reader One", detail: `people ${got.desired.length}; skipped ${JSON.stringify(got.skipped)}` }; });
await row("P3t", "TWIN", "shared strings at the default path are read",
  () => { const got = read(sharedPkg(["Synthetic Reader One"], 0, { declare: false, partName: "xl/sharedStrings.xml" })); return { ok: got.desired[0]?.name === "Synthetic Reader One" }; });
await row("P3b", "DEFECT", "an out-of-range shared-string reference is refused, not read as blank",
  () => expectThrow(() => read(sharedPkg(["Synthetic Reader One"], 7)), "RECONCILIATION_WORKBOOK_UNREADABLE"));
// No cell references the missing part, so ONLY the declared-part guard can refuse this workbook (the
// per-cell guard has nothing to look at) — the row isolates that guard.
await row("P3c", "DEFECT", "a declared shared-strings part missing from the package is refused, even when no cell uses it",
  () => expectThrow(() => read(pkg({ sheets: TWO_SHEETS, extraWorkbookRels: '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="strings/shared.xml"/>' })), "RECONCILIATION_WORKBOOK_UNREADABLE"));
await row("P4", "DEFECT", "a workbook part at a non-default path, declared by the package root, is read",
  () => { const got = people(pkg({ sheets: TWO_SHEETS, workbookPath: "xl/book2.xml", rootRels: true })); return { ok: same(got, THREE), detail: `people read: ${got.length}` }; });
await row("P4t", "TWIN", "a package root that declares the workbook with an absolute path is read",
  () => { const got = people(pkg({ sheets: TWO_SHEETS, rootRels: "absolute" })); return { ok: same(got, THREE) }; });
await row("P4b", "DEFECT", "a package root declaring a workbook part that is not in the package is refused",
  () => { const bytes = pkg({ sheets: TWO_SHEETS, rootRels: true }); const broken = zip({ "_rels/.rels": '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/missing.xml"/></Relationships>' });
    void bytes; return expectThrow(() => read(broken), "RECONCILIATION_WORKBOOK_UNREADABLE"); });
const richText = `<worksheet><sheetData>${rowXml(1, HEADER)}<row r="2">${inline("A2", "1")}<c r="B2" t="inlineStr"><is><r><t>Synthetic</t></r><r><t xml:space="preserve"> Reader One</t></r></is></c>${inline("C2", "reader.one@uid-reader.test")}${inline("D2", "Tax Manager")}${inline("E2", "Active")}${inline("F2", "Tax")}</row></sheetData></worksheet>`;
await row("P5", "DEFECT", "a name written as several formatted runs is read whole, not just its first run",
  () => { const got = read(pkg({ sheets: [{ name: "Kozman & Co", xml: richText }] })); return { ok: got.desired[0]?.name === "Synthetic Reader One", detail: `name read as ${JSON.stringify(got.desired[0]?.name)}` }; });
await row("P6", "DEFECT", "a sheet pointing to a part that is not in the package is refused, not read as empty",
  () => expectThrow(() => read(pkg({ sheets: [TWO_SHEETS[0], { ...TWO_SHEETS[1], omit: true }] })), "RECONCILIATION_WORKBOOK_UNREADABLE"));
await row("P6t", "TWIN", "every sheet part present — not refused",
  () => ({ ok: read(pkg({ sheets: TWO_SHEETS })).desired.length === 3 }));
await row("P7", "DEFECT", "a sheet without the roster header is refused",
  () => expectThrow(() => read(pkg({ sheets: [{ name: "Kozman & Co", rows: KOZMAN_ROWS.slice(1) }] })), "RECONCILIATION_WORKBOOK_NO_HEADER"));
await row("P7t", "TWIN", "the header variants in use are recognised (Sr./No., Title/Position)",
  () => ({ ok: read(pkg({ sheets: [{ name: "Kozman & Co", rows: [["Sr.", "Name", "Email", "Position", "Status", "Department"], ...KOZMAN_ROWS.slice(1)] }] })).desired.length === 2 }));
const headerOnly = [{ name: "Kozman & Co", rows: [HEADER, person(1, "Synthetic Vacancy", "", "Tax Associate", "Not active")] },
  { name: "Benchmark Consultancy", rows: [HEADER] }];
await row("P8", "DEFECT", "a workbook that yields zero people is refused (RECONCILIATION_WORKBOOK_EMPTY)",
  () => expectThrow(() => read(pkg({ sheets: headerOnly })), "RECONCILIATION_WORKBOOK_EMPTY"));
await row("P8t", "TWIN", "a workbook with one person is not refused",
  () => ({ ok: read(pkg({ sheets: [{ name: "Kozman & Co", rows: KOZMAN_ROWS.slice(0, 2) }] })).desired.length === 1 }));
await row("P9", "TWIN", "a sheet with its header and nobody Active is legitimate: counted 0, not refused (operator decision)",
  () => { const got = read(pkg({ sheets: [TWO_SHEETS[0], { name: "Benchmark Consultancy", rows: [HEADER] }] }));
    const bench = got.readCounts?.sheets?.find((s) => s.sheet === "Benchmark Consultancy");
    return { ok: got.desired.length === 2 && bench?.people === 0, detail: `people ${got.desired.length}; Benchmark sheet counts ${JSON.stringify(bench)}` }; });
await row("P10", "DEFECT", "one sheet unreadable while the others read fine — refused as a whole, never a partial read",
  () => expectThrow(() => read(pkg({ sheets: [TWO_SHEETS[0], { name: "Benchmark Consultancy", xml: "<worksheet><sheetData></sheetData></worksheet>" }] })), "RECONCILIATION_WORKBOOK_NO_HEADER"));
await row("P11", "DEFECT", "an Active person in a sheet with no company section is refused, not silently skipped",
  () => expectThrow(() => read(pkg({ sheets: [{ name: "Head Office", rows: [HEADER, person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager")] }] })), "RECONCILIATION_WORKBOOK_NO_COMPANY"));
await row("P11t", "TWIN", "the same sheet with a company section header is read",
  () => ({ ok: read(pkg({ sheets: [{ name: "Head Office", rows: [["Kozman & Co. - Head Office User Accounts"], HEADER, person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager")] }] })).desired.length === 1 }));
await row("P12", "DEFECT", "an Active person above the roster header is refused (the layout cannot be trusted)",
  () => expectThrow(() => read(pkg({ sheets: [{ name: "Kozman & Co", rows: [person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager"), HEADER, KOZMAN_ROWS[2]] }] })), "RECONCILIATION_WORKBOOK_LAYOUT"));
await row("P13", "DEFECT", "a skipped person carries its sheet, its real sheet row and a specific reason — never row null",
  () => { const got = read(pkg({ sheets: [{ name: "Kozman & Co", rows: [["Synthetic Title User Accounts Kozman"], HEADER, KOZMAN_ROWS[1], ["", "", "no.name@uid-reader.test", "Tax Associate", "Active", "Tax"]] }] }));
    return { ok: same(got.skipped, [{ sheet: "Kozman & Co", row: 4, reason: "no-name" }]), detail: JSON.stringify(got.skipped) }; });
// Sheet rows are not always consecutive (Excel omits empty rows): the reported row must be the SHEET row,
// not the position in the parsed list. Rows 1 (header), 4 (person), 9 (vacancy) — nothing in between.
const gappy = `<worksheet><sheetData>${rowXml(1, HEADER)}${rowXml(4, KOZMAN_ROWS[1])}${rowXml(9, ["2", "", "vacancy@uid-reader.test", "Tax Associate", "Not active", "Tax"])}</sheetData></worksheet>`;
await row("P13b", "DEFECT", "a skipped row on a sheet with gaps is reported at its sheet row (9), not its position in the list (3)",
  () => { const got = read(pkg({ sheets: [{ name: "Kozman & Co", xml: gappy }] }));
    return { ok: same(got.skipped, [{ sheet: "Kozman & Co", row: 9, reason: "not-active" }]), detail: JSON.stringify(got.skipped) }; });
await row("P14", "TWIN", "group-label rows (a label in the first column only) are layout, not skipped people",
  () => { const got = read(pkg({ sheets: [{ name: "Kozman & Co", rows: [HEADER, ["Team 1", "", "", "", "", ""], KOZMAN_ROWS[1]] }] }));
    return { ok: got.desired.length === 1 && got.skipped.length === 0, detail: JSON.stringify(got.skipped) }; });
await row("P15", "DEFECT", "per-sheet counts add up: rows seen, people and skipped per sheet, summing to the totals",
  () => { const got = read(pkg({ sheets: TWO_SHEETS })); const c = got.readCounts;
    return { ok: Boolean(c) && c.people === 3 && c.skipped === 1 && same(c.sheets.map((s) => [s.sheet, s.rowsSeen, s.people, s.skipped]), [["Kozman & Co", 4, 2, 1], ["Benchmark Consultancy", 2, 1, 0]]), detail: c ? JSON.stringify(c) : "no per-sheet counts returned" }; });

// ---- second iteration: every silent loss the adversarial pass reproduced (2026-09-19) ----
const cellsRow = (n, cells) => `<row r="${n}">${cells.join("")}</row>`;
const personCells = (n, { a = String(n), b = "Synthetic Reader One", c = "reader.one@uid-reader.test", d = "Tax Manager", e = "Active", f = "Tax" } = {}) =>
  [inline(`A${n}`, a), inline(`B${n}`, b), inline(`C${n}`, c), inline(`D${n}`, d), inline(`E${n}`, e), inline(`F${n}`, f)];
const oneSheet = (body, extra = "") => pkg({ sheets: [{ name: "Kozman & Co", xml: `<worksheet><sheetData>${rowXml(1, HEADER)}${body}</sheetData>${extra}</worksheet>` }] });
await row("P16", "DEFECT", "an Active, named person with no email is skipped as no-email (never persisted with an empty email)",
  () => { const got = read(oneSheet(cellsRow(2, personCells(2)) + rowXml(3, ["2", "Synthetic Reader Two", "", "Tax Associate", "Active", "Tax"])));
    return { ok: got.desired.length === 1 && same(got.skipped, [{ sheet: "Kozman & Co", row: 3, reason: "no-email" }]), detail: JSON.stringify(got.skipped) }; });
await row("P17", "DEFECT", "a header whose third column is not Email (e.g. Phone) is not the roster header — refused, a phone is never read as an email",
  () => expectThrow(() => read(pkg({ sheets: [{ name: "Kozman & Co", rows: [["No.", "Name", "Phone", "Title", "Status", "Department"], person(1, "Synthetic Reader One", "0100000000", "Tax Manager")] }] })), "RECONCILIATION_WORKBOOK_LAYOUT"));
await row("P17b", "DEFECT", "a header whose fourth column is not Title/Position is refused",
  () => expectThrow(() => read(pkg({ sheets: [{ name: "Kozman & Co", rows: [["No.", "Name", "Email", "Grade", "Status", "Department"], person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager")] }] })), "RECONCILIATION_WORKBOOK_LAYOUT"));
const formulaStatus = (v) => [inline("A2", "1"), inline("B2", "Synthetic Reader One"), inline("C2", "reader.one@uid-reader.test"), inline("D2", "Tax Manager"), `<c r="E2"${v === null ? "" : ' t="str"'}><f>IF(TRUE,"Active","Left")</f><v>${v ?? ""}</v></c>`, inline("F2", "Tax")];
await row("P20", "DEFECT", "a formula with no stored value (openpyxl re-save) in a roster column is refused, not read as blank",
  () => expectThrow(() => read(oneSheet(cellsRow(2, formulaStatus(null)))), "RECONCILIATION_WORKBOOK_UNREADABLE"));
await row("P20t", "TWIN", "a formula WITH its stored value (the Excel shape) is read",
  () => ({ ok: read(oneSheet(cellsRow(2, formulaStatus("Active")))).desired.length === 1 }));
await row("P20c", "TWIN", "a formula with no stored value OUTSIDE the roster columns (H) does not refuse the file",
  () => ({ ok: read(oneSheet(cellsRow(2, [...personCells(2), '<c r="H2"><f>NOW()</f><v/></c>']))).desired.length === 1 }));
await row("P21", "DEFECT", "cells written without r= take the next column (ECMA-376), not column A — the person is read",
  () => { const cells = person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager").map((value) => `<c t="inlineStr"><is><t>${esc(value)}</t></is></c>`);
    const got = read(oneSheet(`<row r="2">${cells.join("")}</row>`)); return { ok: got.desired[0]?.email === "reader.one@uid-reader.test", detail: `people ${got.desired.length}` }; });
await row("P22", "DEFECT", "a PERSON whose notes say 'user accounts' is read as a person, not consumed as a section title",
  () => { const got = read(oneSheet(cellsRow(2, [...personCells(2), inline("G2", "user accounts pending")])));
    return { ok: got.desired.length === 1 && got.desired[0].companyKey === "kozman", detail: `people ${got.desired.length}` }; });
await row("P22b", "DEFECT", "a note mentioning the OTHER company's 'user accounts' does not move the people below to that company",
  () => { const got = read(oneSheet(cellsRow(2, [...personCells(2), inline("G2", "also needs Benchmark user accounts")])
      + cellsRow(3, personCells(3, { b: "Synthetic Reader Two", c: "reader.two@uid-reader.test", d: "Managing Partner" }))));
    return { ok: got.desired.length === 2 && got.desired.every((d) => d.companyKey === "kozman"), detail: JSON.stringify(got.desired.map((d) => d.companyKey)) }; });
await row("P23", "DEFECT", "Excel's _xHHHH_ escapes are decoded: 'Active_x000D_' is Active and an email carries no _x000d_ suffix",
  () => { const got = read(oneSheet(cellsRow(2, personCells(2, { c: "reader.one@uid-reader.test_x000D_", e: "Active_x000D_" }))));
    return { ok: got.desired[0]?.email === "reader.one@uid-reader.test", detail: JSON.stringify(got.desired.map((d) => d.email)) }; });
const sectioned = (second) => pkg({ sheets: [{ name: "Head Office", rows: [["Kozman & Co. - Synthetic User Accounts"], HEADER, person(1, "Synthetic Reader One", "reader.one@uid-reader.test", "Tax Manager"), ...second] }] });
await row("P24", "DEFECT", "a second section laid out one column to the right is refused (its header does not match), not read as not-active",
  () => expectThrow(() => read(sectioned([["Benchmark Consultancy - Synthetic User Accounts"], ["", ...HEADER], ["", ...person(1, "Synthetic Reader Three", "reader.three@uid-reader.test", "Accountant")]])), "RECONCILIATION_WORKBOOK_LAYOUT"));
await row("P24b", "DEFECT", "a second section without its own header is refused, not read under the first section's header",
  () => expectThrow(() => read(sectioned([["Benchmark Consultancy - Synthetic User Accounts"], person(1, "Synthetic Reader Three", "reader.three@uid-reader.test", "Accountant")])), "RECONCILIATION_WORKBOOK_LAYOUT"));
await row("P24t", "TWIN", "two aligned sections, each with its header, are read with the right company each (the Head Office shape)",
  () => { const got = read(sectioned([["Benchmark Consultancy - Synthetic User Accounts"], HEADER, person(1, "Synthetic Reader Three", "reader.three@uid-reader.test", "Accountant")]));
    return { ok: same(got.desired.map((d) => d.companyKey), ["kozman", "benchmark"]), detail: JSON.stringify(got.desired.map((d) => d.companyKey)) }; });
await row("P25", "DEFECT", "a Status cell merged down several people is refused (only the first row stores the value)",
  () => expectThrow(() => read(oneSheet(cellsRow(2, personCells(2)) + cellsRow(3, personCells(3, { b: "Synthetic Reader Two", c: "reader.two@uid-reader.test", e: "" })),
    '<mergeCells count="1"><mergeCell ref="E2:E3"/></mergeCells>')), "RECONCILIATION_WORKBOOK_LAYOUT"));
await row("P25t", "TWIN", "a title merged ACROSS one row (A1:F1, as the operator's sheets do) is layout, not refused",
  () => ({ ok: read(pkg({ sheets: [{ name: "Kozman & Co", xml: `<worksheet><sheetData>${rowXml(1, ["Kozman & Co. - Synthetic User Accounts"])}${rowXml(2, HEADER)}${cellsRow(3, personCells(3))}</sheetData><mergeCells count="1"><mergeCell ref="A1:F1"/></mergeCells></worksheet>` }] })).desired.length === 1 }));
await row("P26", "DEFECT", "a label naming a company without 'User Accounts' is refused (its people would keep the previous company)",
  // "Managing Partner" exists in BOTH companies' maps, so on the base the Benchmark partner is read as Kozman in silence.
  () => expectThrow(() => read(sectioned([["Benchmark Consultancy - Team"], HEADER, person(1, "Synthetic Partner", "partner@uid-reader.test", "Managing Partner")])), "RECONCILIATION_WORKBOOK_LAYOUT"));
await row("P27", "DEFECT", "a shared-string cell with an empty <v/> is refused, not read as string 0",
  () => { const bytes = pkg({ sheets: [{ name: "Kozman & Co", xml: `<worksheet><sheetData>${rowXml(1, HEADER)}<row r="2">${inline("A2", "1")}<c r="B2" t="s"><v/></c>${inline("C2", "reader.one@uid-reader.test")}${inline("D2", "Tax Manager")}${inline("E2", "Active")}${inline("F2", "Tax")}</row></sheetData></worksheet>` }],
      extraWorkbookRels: '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>',
      extra: { "xl/sharedStrings.xml": "<sst><si><t>Synthetic Reader Zero</t></si></sst>" } });
    return expectThrow(() => read(bytes), "RECONCILIATION_WORKBOOK_UNREADABLE"); });
await row("P28", "DEFECT", "a package with two entries of the same name is refused, never read from whichever comes last",
  () => { const good1 = sheetXml(KOZMAN_ROWS); const other = sheetXml([HEADER]);
    const base = pkg({ sheets: [{ name: "Kozman & Co", rows: KOZMAN_ROWS }] });
    void base; const entries = [["xl/workbook.xml", '<workbook><sheets><sheet name="Kozman &amp; Co" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml", good1], ["xl/worksheets/sheet1.xml", other]];
    return expectThrow(() => read(zip(entries)), "RECONCILIATION_WORKBOOK_UNREADABLE"); });
await row("P29", "DEFECT", "namespace-prefixed rows and cells (<x:row>, <x:c>) are read, not skipped",
  () => { const px = (n, values) => `<x:row r="${n}">${values.map((v, i) => `<x:c r="${col(i)}${n}" t="inlineStr"><x:is><x:t>${esc(v)}</x:t></x:is></x:c>`).join("")}</x:row>`;
    const got = read(pkg({ sheets: [{ name: "Kozman & Co", xml: `<worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml(1, HEADER)}${px(2, KOZMAN_ROWS[1])}</sheetData></worksheet>` }] }));
    return { ok: got.desired.length === 1, detail: `people ${got.desired.length}` }; });
await row("P29b", "DEFECT", "attributes written with spaces around '=' are read (r = \"B2\")",
  () => { const cells = KOZMAN_ROWS[1].map((v, i) => `<c r = "${col(i)}2" t = "inlineStr"><is><t>${esc(v)}</t></is></c>`);
    const got = read(oneSheet(`<row r = "2">${cells.join("")}</row>`)); return { ok: got.desired[0]?.name === "Synthetic Reader One", detail: `people ${got.desired.length}` }; });
await row("P30", "DEFECT", "a CDATA section is read as its text, not as the literal '<![CDATA[…]]>'",
  () => { const got = read(oneSheet(cellsRow(2, [inline("A2", "1"), `<c r="B2" t="inlineStr"><is><t><![CDATA[Synthetic Reader One]]></t></is></c>`, ...personCells(2).slice(2)])));
    return { ok: got.desired[0]?.name === "Synthetic Reader One", detail: JSON.stringify(got.desired.map((d) => d.name)) }; });
await row("P31", "DEFECT", "an error value (#N/A) in a roster column is refused, never read as an email",
  () => expectThrow(() => read(oneSheet(cellsRow(2, [inline("A2", "1"), inline("B2", "Synthetic Reader One"), '<c r="C2" t="e"><v>#N/A</v></c>', inline("D2", "Tax Manager"), inline("E2", "Active"), inline("F2", "Tax")]))), "RECONCILIATION_WORKBOOK_UNREADABLE"));
// The runbook's FIRST command is the read-only dry-run tool, a third consumer of the reader. On the base it
// printed desiredCount 0 and exited 0 for an empty roster: the P1 defect, one step before any preview.
const dryRun = (sheets, label) => { const wb = path.join(scratch, `dry-${label}.xlsx`); fs.writeFileSync(wb, pkg({ sheets }));
  const dataDir = path.join(scratch, `dry-${label}-data`); fs.mkdirSync(dataDir, { recursive: true });
  const r = spawnSync(process.execPath, [path.join(SUBJECT, "docs/uid1723-account-reconciliation.mjs"), "--dry-run", `--workbook=${wb}`, `--data-dir=${dataDir}`,
    "--kozman-company-id=101", "--benchmark-company-id=202"], { cwd: SUBJECT, encoding: "utf8", timeout: 20000 });
  return { status: r.status, stdout: r.stdout || "", all: `${r.stdout}${r.stderr}` }; };
await row("P32", "DEFECT", "the runbook's read-only dry-run tool refuses an empty roster (RECONCILIATION_WORKBOOK_EMPTY, non-zero exit), never prints desiredCount 0",
  () => { const r = dryRun(headerOnly, "empty");
    return { ok: r.status !== 0 && /RECONCILIATION_WORKBOOK_EMPTY/.test(r.all) && !/"desiredCount"/.test(r.stdout),
      detail: `exit ${r.status}; ${r.all.split("\n").find((l) => /desiredCount|RECONCILIATION_/.test(l))?.trim() || r.all.trim().slice(0, 100)}` }; });
await row("P32t", "TWIN", "the dry-run tool reads a good roster and exits 0 with every person",
  () => { const r = dryRun(TWO_SHEETS, "good"); let n = null; try { n = JSON.parse(r.stdout).desiredCount; } catch { /* not JSON: n stays null */ }
    return { ok: r.status === 0 && n === 3, detail: `exit ${r.status}; desiredCount ${n}` }; });

// ================================ PREVIEW / APPLY (module) =================================================
const stores = (name, accounts) => {
  const dir = path.join(scratch, name); fs.mkdirSync(dir, { recursive: true });
  const paths = { accountsPath: path.join(dir, "accounts.json"), rolesPath: path.join(dir, "roles.json"), auditPath: path.join(dir, "audit-log.json"),
    previewPath: path.join(dir, ".uid1723-reconciliation-previews.json") };
  fs.writeFileSync(paths.accountsPath, `${JSON.stringify(accounts, null, 2)}\n`); fs.writeFileSync(paths.rolesPath, "[]\n"); fs.writeFileSync(paths.auditPath, "[]\n");
  return paths;
};
const LEGACY = [{ id: 1, name: "Synthetic Administrator", email: "admin@uid-reader.test", roleKey: "admin", roleTemplateKey: "administrator", status: "active" },
  { id: 10, name: "Old Synthetic Name", email: "reader.one@uid-reader.test", roleKey: "employee", roleTemplateKey: "staff_basic", status: "active" }];
// Computed defensively: under a reader that refuses everything (a mutant), the module rows must still run
// and go red, not crash the harness before they are reached.
let good; try { good = read(pkg({ sheets: TWO_SHEETS })); } catch (error) { good = { desired: [], skipped: [], readCounts: null, error: error?.code || String(error) }; }
const sourceHash = crypto.createHash("sha256").update("roster-reader-matrix").digest("hex");
const previewWith = (paths, extra = {}) => rec.createAccountReconciliationPreview({ ...paths, desired: good.desired, skipped: good.skipped,
  readCounts: good.readCounts, sourceHash, authenticatedAccountId: 1, ...extra });
const applyWith = (paths, token, extra = {}) => rec.applyAccountReconciliation({ ...paths, desired: good.desired, skipped: good.skipped,
  readCounts: good.readCounts, sourceHash, previewToken: token, authenticatedAccountId: 1, ...extra });
const refusedNoLedger = (name, fn, code) => { const paths = stores(name, LEGACY); const before = fs.readFileSync(paths.accountsPath);
  const r = expectThrow(() => fn(paths), code);
  const clean = !fs.existsSync(paths.previewPath) && Buffer.compare(before, fs.readFileSync(paths.accountsPath)) === 0;
  return { ok: r.ok && clean, detail: `${r.detail}; ledger written: ${fs.existsSync(paths.previewPath)}` }; };

await row("M1", "DEFECT", "preview of zero people is refused — no token, no ledger written",
  () => refusedNoLedger("m1", (p) => previewWith(p, { desired: [], skipped: [], readCounts: null }), "RECONCILIATION_WORKBOOK_EMPTY"));
await row("M1t", "TWIN", "preview of people is not refused — a token is issued",
  () => { const r = previewWith(stores("m1t", LEGACY)); return { ok: typeof r.previewToken === "string" && r.plan.desiredCount === 3 }; });
await row("M2", "DEFECT", "an expected count that differs from the people read refuses the preview — no token, no ledger",
  () => refusedNoLedger("m2", (p) => previewWith(p, { expectedPeople: 5 }), "RECONCILIATION_COUNT_MISMATCH"));
await row("M2t", "TWIN", "INVERSE: an expected count equal to the people read is not refused",
  () => { const r = previewWith(stores("m2t", LEGACY), { expectedPeople: 3 }); return { ok: typeof r.previewToken === "string" }; });
await row("M2i", "DEFECT", "an expected count that is not a positive whole number is refused",
  () => refusedNoLedger("m2i", (p) => previewWith(p, { expectedPeople: 0 }), "RECONCILIATION_REQUEST_INVALID"));
await row("M3", "DEFECT", "apply refuses when its counts differ from the ones the preview recorded — nothing written",
  () => { const paths = stores("m3", LEGACY); const p = previewWith(paths); const before = fs.readFileSync(paths.accountsPath);
    const recorded = good.readCounts ?? { people: 3, skipped: 1, sheets: [{ sheet: "Kozman & Co", rowsSeen: 4, people: 2, skipped: 1 }, { sheet: "Benchmark Consultancy", rowsSeen: 2, people: 1, skipped: 0 }] };
    const other = { ...recorded, sheets: recorded.sheets.map((s, i) => (i === 0 ? { ...s, rowsSeen: s.rowsSeen + 1 } : s)) };
    const r = expectThrow(() => applyWith(paths, p.previewToken, { readCounts: other }), "RECONCILIATION_COUNTS_CHANGED");
    return { ok: r.ok && Buffer.compare(before, fs.readFileSync(paths.accountsPath)) === 0, detail: r.detail }; });
await row("M3t", "TWIN", "INVERSE: apply with the counts the preview recorded is applied",
  () => { const paths = stores("m3t", LEGACY); const p = previewWith(paths); const a = applyWith(paths, p.previewToken);
    return { ok: Array.isArray(a.changedIds) && a.changedIds.includes(10) && a.created.length === 2, detail: `changed ${JSON.stringify(a.changedIds)}; created ${a.created.length}` }; });
await row("M4", "DEFECT", "counts that do not add up to the people read are refused",
  () => refusedNoLedger("m4", (p) => previewWith(p, { readCounts: { ...good.readCounts, people: 4 } }), "RECONCILIATION_COUNTS_INCONSISTENT"));
await row("M5", "DEFECT", "apply with an expected count that differs from the people read is refused before any write",
  () => { const paths = stores("m5", LEGACY); const p = previewWith(paths); const before = fs.readFileSync(paths.accountsPath);
    const r = expectThrow(() => applyWith(paths, p.previewToken, { expectedPeople: 2 }), "RECONCILIATION_COUNT_MISMATCH");
    return { ok: r.ok && Buffer.compare(before, fs.readFileSync(paths.accountsPath)) === 0, detail: r.detail }; });
await row("M4b", "DEFECT", "per-sheet people that do not sum to the people read are refused (the total alone is right)",
  () => { const c = good.readCounts ?? { people: 3, skipped: 1, sheets: [{ sheet: "Kozman & Co", rowsSeen: 4, people: 2, skipped: 1 }] };
    return refusedNoLedger("m4b", (p) => previewWith(p, { readCounts: { ...c, sheets: c.sheets.map((s, i) => (i === 0 ? { ...s, people: s.people + 1 } : s)) } }), "RECONCILIATION_COUNTS_INCONSISTENT"); });
await row("M6", "DEFECT", "apply must state the expected count the preview checked — dropping it is refused before any write",
  () => { const paths = stores("m6", LEGACY); const p = previewWith(paths, { expectedPeople: 3 }); const before = fs.readFileSync(paths.accountsPath);
    const r = expectThrow(() => applyWith(paths, p.previewToken), "RECONCILIATION_EXPECTED_CHANGED");
    return { ok: r.ok && Buffer.compare(before, fs.readFileSync(paths.accountsPath)) === 0, detail: r.detail }; });
await row("M6t", "TWIN", "INVERSE: apply stating the same expected count as its preview is applied",
  () => { const paths = stores("m6t", LEGACY); const p = previewWith(paths, { expectedPeople: 3 }); const a = applyWith(paths, p.previewToken, { expectedPeople: 3 });
    return { ok: Array.isArray(a.changedIds) && a.changedIds.includes(10), detail: `changed ${JSON.stringify(a.changedIds)}` }; });

// ======================================= CLIENT ===========================================================
const clientPath = path.join(SUBJECT, "docs/uid1734-reconciliation-preview-client.mjs");
const wbFile = path.join(scratch, "client-roster.xlsx"); fs.writeFileSync(wbFile, pkg({ sheets: TWO_SHEETS }));
const runClient = (...args) => { const r = spawnSync(process.execPath, [clientPath, ...args], { cwd: SUBJECT, encoding: "utf8", timeout: 20000, stdio: ["pipe", "pipe", "pipe"] });
  return `${r.stdout}${r.stderr}`; };
await row("C1", "REGRESSION", "client: --apply is still refused (preview-only), with or without --expected-people",
  () => ({ ok: /ARGUMENTS_INVALID/.test(runClient(`--workbook=${wbFile}`, "--apply")) && /ARGUMENTS_INVALID/.test(runClient(`--workbook=${wbFile}`, "--expected-people=3", "--apply")) }));
await row("C2", "REGRESSION", "client: --expected-people=0, =abc and a repeated flag are refused",
  () => ({ ok: ["--expected-people=0", "--expected-people=abc"].every((a) => /ARGUMENTS_INVALID/.test(runClient(`--workbook=${wbFile}`, a)))
    && /ARGUMENTS_INVALID/.test(runClient(`--workbook=${wbFile}`, "--expected-people=3", "--expected-people=3")) }));
await row("C3", "DEFECT", "client: --workbook plus --expected-people=N is accepted (reaches the credential prompt, sends nothing)",
  () => { const out = runClient(`--workbook=${wbFile}`, "--expected-people=3"); return { ok: /INTERACTIVE_TTY_REQUIRED/.test(out), detail: out.trim().slice(0, 160) }; });
const payloadBase = { mode: "preview", businessWrites: 0, odooCalls: 0, previewToken: "t", matched: [], legacyMigrations: [], conflicts: [],
  missing: [{ companyKey: "kozman", person: "Synthetic Reader One", position: "Tax Manager", roleTemplateKey: "staff_oversight" }],
  skipped: [], matchedCount: 0, changedCount: 0, legacyMigrationCount: 0, missingCount: 1, skippedCount: 0, conflictCount: 0 };
const counts1 = { people: 1, skipped: 0, sheets: [{ sheet: "Kozman & Co", rowsSeen: 2, people: 1, skipped: 0 }] };
await row("C4", "DEFECT", "client: a preview without per-sheet counts is refused, not shown",
  () => { try { client.sanitizePreviewLedger({ ...payloadBase }); return { ok: false, detail: "accepted" }; } catch (e) { return { ok: e.code === "PREVIEW_LEDGER_INVALID", detail: e.code }; } });
await row("C5", "DEFECT", "client: per-sheet counts that do not add up are refused",
  () => { try { client.sanitizePreviewLedger({ ...payloadBase, readCounts: { ...counts1, sheets: [{ ...counts1.sheets[0], people: 2 }] } }); return { ok: false, detail: "accepted" }; }
    catch (e) { return { ok: e.code === "PREVIEW_LEDGER_INVALID", detail: e.code }; } });
await row("C6", "TWIN", "client: a preview whose counts account for every person is accepted and printed per sheet",
  () => { const l = client.sanitizePreviewLedger({ ...payloadBase, readCounts: counts1 }); return { ok: l.peopleRead === 1 && same(l.sheets, counts1.sheets), detail: JSON.stringify({ peopleRead: l.peopleRead, sheets: l.sheets }) }; });
// One row per clause of the client's "accounts for every person" check — each payload breaks exactly one.
const ledgerRefused = (payload, options, code = "PREVIEW_LEDGER_INVALID") => {
  try { client.sanitizePreviewLedger(payload, options); return { ok: false, detail: "accepted" }; } catch (e) { return { ok: e.code === code, detail: e.code }; } };
const skippedPayload = { ...payloadBase, skipped: [{ sheet: "Kozman & Co", row: 3, reason: "not-active" }], skippedCount: 1,
  readCounts: { people: 1, skipped: 1, sheets: [{ sheet: "Kozman & Co", rowsSeen: 3, people: 1, skipped: 1 }] } };
for (const [id, label, payload] of [
  ["C7a", "a preview reading zero people", { ...payloadBase, missing: [], missingCount: 0, readCounts: { people: 0, skipped: 0, sheets: [{ sheet: "Kozman & Co", rowsSeen: 1, people: 0, skipped: 0 }] } }],
  ["C7b", "people that are not the people the plan covers (matched + creations)", { ...payloadBase, readCounts: { people: 2, skipped: 0, sheets: [{ sheet: "Kozman & Co", rowsSeen: 3, people: 2, skipped: 0 }] } }],
  ["C7c", "a skipped total that is not the skipped rows listed", { ...skippedPayload, readCounts: { ...skippedPayload.readCounts, skipped: 2, sheets: [{ ...skippedPayload.readCounts.sheets[0], skipped: 2, rowsSeen: 4 }] } }],
  ["C7d", "per-sheet skipped that do not sum to the skipped total", { ...skippedPayload, readCounts: { ...skippedPayload.readCounts, sheets: [{ ...skippedPayload.readCounts.sheets[0], skipped: 0 }] } }],
  ["C7e", "a skipped row on a sheet the counts do not list", { ...skippedPayload, skipped: [{ sheet: "Elsewhere", row: 3, reason: "not-active" }] }],
  ["C7f", "a skipped row without a sheet row number", { ...skippedPayload, skipped: [{ sheet: "Kozman & Co", row: null, reason: "not-active" }] }],
  ["C7g", "the same sheet listed twice", { ...payloadBase, readCounts: { people: 1, skipped: 0, sheets: [{ sheet: "Kozman & Co", rowsSeen: 2, people: 1, skipped: 0 }, { sheet: "Kozman & Co", rowsSeen: 1, people: 0, skipped: 0 }] } }],
  ["C7h", "a sheet whose rows seen cannot hold its people and skipped", { ...payloadBase, readCounts: { people: 1, skipped: 0, sheets: [{ sheet: "Kozman & Co", rowsSeen: 0, people: 1, skipped: 0 }] } }],
  ["C7i", "a server echo of expectedPeople that is not the people read", { ...payloadBase, expectedPeople: 2, readCounts: counts1 }],
]) await row(id, "DEFECT", `client: refuses ${label}`, () => ledgerRefused(payload));
await row("C8", "DEFECT", "client: compares the preview with the number the OPERATOR typed, not only the server's echo",
  () => ledgerRefused({ ...payloadBase, expectedPeople: 1, readCounts: counts1 }, { expectedPeople: 2 }, "PREVIEW_COUNT_MISMATCH"));
await row("C8b", "DEFECT", "client: refuses a preview that does not echo the operator's number at all (the server never checked it)",
  () => ledgerRefused({ ...payloadBase, readCounts: counts1 }, { expectedPeople: 1 }, "PREVIEW_COUNT_MISMATCH"));
await row("C8t", "TWIN", "client: the operator's number, echoed and equal to the people read, is accepted",
  () => { const l = client.sanitizePreviewLedger({ ...payloadBase, expectedPeople: 1, readCounts: counts1 }, { expectedPeople: 1 }); return { ok: l.peopleRead === 1 && l.expectedPeople === 1 }; });
await row("C9", "DEFECT", "client: --expected-people=N is parsed into the number sent (the argument contract, without a terminal)",
  () => { const a = client.parseClientArguments([`--workbook=${wbFile}`, "--expected-people=7"]); const b = client.parseClientArguments([`--workbook=${wbFile}`]);
    return { ok: a.expectedPeople === 7 && a.workbookPath === wbFile && b.expectedPeople === null, detail: JSON.stringify([a.expectedPeople, b.expectedPeople]) }; });
// The parser's pattern is the ONLY guard for these: Number() reads 1e1 as 10, 0x10 as 16 and 3.0 as 3, and
// the later positive-integer check accepts all three. (0 is also refused later; it is here so the row names
// the parser's whole contract.) C9 is the twin: =7 is accepted.
await row("C9b", "DEFECT", "client: the parser refuses --expected-people values Number() would take but are not plain positive integers (0, 1e1, 0x10, 3.0, 01)",
  () => { const wrong = ["0", "1e1", "0x10", "3.0", "01"].filter((v) => { try { client.parseClientArguments([`--workbook=${wbFile}`, `--expected-people=${v}`]); return true; }
    catch (e) { return e.code !== "ARGUMENTS_INVALID"; } });
    return { ok: wrong.length === 0, detail: wrong.length ? `accepted or refused for another reason: ${wrong.join(", ")}` : "all five refused" }; });

// ================================= ROUTE (the real server, booted from --subject) =========================
async function routeSection() {
  const root = path.join(scratch, "http"); const dataDir = path.join(root, "data"); const sessionDir = path.join(root, "sessions");
  fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(sessionDir, { recursive: true });
  const password = "Roster-Reader-Synthetic-Password-7!";
  const hash = (v) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(v, salt, 64).toString("hex")}`; };
  fs.writeFileSync(path.join(dataDir, "accounts.json"), `${JSON.stringify([
    { id: 1, name: "Synthetic Administrator", email: "admin@uid-reader.test", role: "Administrator", position: "Administrator", roleKey: "admin",
      roleTemplateKey: "administrator", companyId: 101, capabilityOverrides: { allow: [], deny: [] }, status: "active", passwordHash: hash(password), allowedPages: null },
    { id: 10, name: "Old Synthetic Name", email: "reader.one@uid-reader.test", role: "Old", position: "Old", roleKey: "employee", roleTemplateKey: "staff_basic",
      companyId: 0, capabilityOverrides: { allow: [], deny: [] }, status: "active", passwordHash: hash(password), allowedPages: null },
  ], null, 2)}\n`);
  fs.writeFileSync(path.join(dataDir, "roles.json"), "[]\n"); fs.writeFileSync(path.join(dataDir, "audit-log.json"), "[]\n");
  let odooCalls = 0; let output = "";
  const trap = http.createServer((_q, s) => { odooCalls += 1; s.writeHead(500); s.end("{}"); });
  await new Promise((r) => trap.listen(0, "127.0.0.1", r));
  // A port nobody holds, checked by binding it first: a server already on the port would otherwise answer
  // for the subject and the section would grade the wrong process.
  let port = 0;
  for (let attempt = 0; attempt < 20 && !port; attempt += 1) {
    const candidate = 20000 + Math.floor(Math.random() * 20000);
    const free = await new Promise((resolve) => { const probe = http.createServer(); probe.once("error", () => resolve(false)); probe.listen(candidate, "127.0.0.1", () => probe.close(() => resolve(true))); });
    if (free) port = candidate;
  }
  if (!port) { console.log("COULD NOT LOOK: no free port"); return false; }
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["server/index.js"], { cwd: SUBJECT, stdio: ["ignore", "pipe", "pipe"], env: {
    ...process.env, DATA_DIR: dataDir, SESSION_DIR: sessionDir, API_PORT: String(port), PORT: String(port), NODE_ENV: "development",
    ROUTE_AUTHORITY_MODE: "enforce", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", UID1723_KOZMAN_COMPANY_ID: "101", UID1723_BENCHMARK_COMPANY_ID: "202",
    DOTENV_CONFIG_PATH: path.join(root, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${trap.address().port}`), ODOO_DB: "roster_reader_synthetic",
    ODOO_WRITE_ALLOWED_DBS: "roster_reader_synthetic", ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "roster-reader-synthetic", AZURE_REDIRECT_URI: `${base}/auth/callback` } });
  child.stdout.on("data", (c) => { output += c; }); child.stderr.on("data", (c) => { output += c; });
  try {
    let ready = false;
    for (let i = 0; i < 300 && !ready; i += 1) { try { ready = (await fetch(`${base}/health`)).ok; } catch {} if (!ready) await new Promise((r) => setTimeout(r, 50)); }
    if (!ready) { console.log(`COULD NOT LOOK: server did not start\n${output.slice(-1500)}`); return false; }
    if (child.exitCode !== null || /EADDRINUSE/.test(output)) { console.log(`COULD NOT LOOK: the answering server is not the one spawned\n${output.slice(-600)}`); return false; }
    const login = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@uid-reader.test", password }) });
    if (login.status !== 200) { console.log(`COULD NOT LOOK: admin sign-in ${login.status}`); return false; }
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    const post = async (body) => { const r = await fetch(`${base}/integrations/odoo/admin/account-reconciliation`, { method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
    const ledger = path.join(dataDir, ".uid1723-reconciliation-previews.json");
    const ledgerBytes = () => (fs.existsSync(ledger) ? fs.readFileSync(ledger).toString("base64") : "absent");
    const b64 = (bytes) => bytes.toString("base64");
    const refused = async (body, status, code) => { const before = ledgerBytes(); const accountsBefore = fs.readFileSync(path.join(dataDir, "accounts.json"));
      const r = await post(body);
      const ok = r.status === status && r.body.code === code && !r.body.previewToken && ledgerBytes() === before
        && Buffer.compare(accountsBefore, fs.readFileSync(path.join(dataDir, "accounts.json"))) === 0;
      return { ok, detail: `HTTP ${r.status} ${r.body.code || ""}; token ${Boolean(r.body.previewToken)}; ledger unchanged ${ledgerBytes() === before}; readCounts ${JSON.stringify(r.body.readCounts?.people ?? null)}` }; };

    await row("R1", "DEFECT", "route: an openpyxl-written roster previews every person, with per-sheet counts",
      async () => { const r = await post({ mode: "preview", workbookBase64: b64(OPENPYXL) });
        return { ok: r.status === 200 && r.body.desiredCount === 3 && r.body.readCounts?.people === 3, detail: `HTTP ${r.status}; desired ${r.body.desiredCount}; readCounts ${JSON.stringify(r.body.readCounts?.sheets?.map((s) => s.people))}` }; });
    const emptyWb = pkg({ sheets: headerOnly });
    await row("R2", "DEFECT", "route: preview of a zero-people roster is refused — named code, no token, ledger not written, counts returned",
      async () => { const before = ledgerBytes(); const r = await post({ mode: "preview", workbookBase64: b64(emptyWb) });
        const counts = r.body.readCounts;
        return { ok: r.status === 400 && r.body.code === "RECONCILIATION_WORKBOOK_EMPTY" && !r.body.previewToken && ledgerBytes() === before
          && counts?.people === 0 && Array.isArray(counts?.sheets) && counts.sheets.length === 2,
          detail: `HTTP ${r.status} ${r.body.code || ""}; counts ${JSON.stringify(counts?.sheets?.map((s) => [s.sheet, s.people]) ?? null)}` }; });
    await row("R3", "DEFECT", "route: apply of a zero-people roster is refused with the same named code",
      async () => { const p = await post({ mode: "preview", workbookBase64: b64(emptyWb) });   // the base issues a token here; the fix does not
        return refused({ mode: "apply", workbookBase64: b64(emptyWb), previewToken: p.body.previewToken || "no-token-was-issued", confirmation: "UID1723-APPLY-v1" }, 400, "RECONCILIATION_WORKBOOK_EMPTY"); });
    await row("R4", "DEFECT", "route: one sheet unreadable, the other fine — refused, no token, ledger not written",
      async () => refused({ mode: "preview", workbookBase64: b64(pkg({ sheets: [TWO_SHEETS[0], { ...TWO_SHEETS[1], omit: true }] })) }, 400, "RECONCILIATION_WORKBOOK_UNREADABLE"));
    await row("R5", "DEFECT", "route: expectedPeople that differs is refused (409), with the per-sheet counts, no token, ledger not written",
      async () => { const r = await post({ mode: "preview", workbookBase64: b64(pkg({ sheets: TWO_SHEETS })), expectedPeople: 4 });
        return { ok: r.status === 409 && r.body.code === "RECONCILIATION_COUNT_MISMATCH" && r.body.readCounts?.people === 3 && !r.body.previewToken,
          detail: `HTTP ${r.status} ${r.body.code || ""}; readCounts ${r.body.readCounts?.people ?? "absent"}` }; });
    await row("R8", "REGRESSION", "route: expectedPeople that is not a positive JSON integer is refused (\"3\", 0, -2, 2.5, null)",
      async () => { const outs = []; for (const v of ["3", 0, -2, 2.5, null]) outs.push(await refused({ mode: "preview", workbookBase64: b64(pkg({ sheets: TWO_SHEETS })), expectedPeople: v }, 400, "RECONCILIATION_REQUEST_INVALID"));
        return { ok: outs.every((o) => o.ok), detail: outs.map((o) => o.detail.split(";")[0]).join(" | ") }; });
    await row("R9", "REGRESSION", "route: an unknown extra field is still refused (the schema stays exact apart from expectedPeople)",
      async () => refused({ mode: "preview", workbookBase64: b64(pkg({ sheets: TWO_SHEETS })), actorId: 1 }, 400, "RECONCILIATION_REQUEST_INVALID"));
    await row("R10", "TWIN", "route: a legitimate header-only sheet is accepted and counted 0",
      async () => { const r = await post({ mode: "preview", workbookBase64: b64(pkg({ sheets: [TWO_SHEETS[0], { name: "Benchmark Consultancy", rows: [HEADER] }] })) });
        return { ok: r.status === 200 && r.body.readCounts?.sheets?.[1]?.people === 0 && typeof r.body.previewToken === "string", detail: `HTTP ${r.status}; ${JSON.stringify(r.body.readCounts?.sheets)}` }; });
    const full = b64(pkg({ sheets: TWO_SHEETS }));
    await row("R6", "TWIN", "route INVERSE: every sheet reads, totals right, expectedPeople matches — preview AND apply are not refused",
      async () => { const p = await post({ mode: "preview", workbookBase64: full, expectedPeople: 3 });
        if (p.status !== 200) return { ok: false, detail: `preview HTTP ${p.status} ${p.body.code || ""}` };
        const a = await post({ mode: "apply", workbookBase64: full, expectedPeople: 3, previewToken: p.body.previewToken, confirmation: "UID1723-APPLY-v1" });
        return { ok: a.status === 200 && a.body.changedIds?.includes(10) && a.body.readCounts?.people === 3, detail: `apply HTTP ${a.status} ${a.body.code || ""}; changed ${JSON.stringify(a.body.changedIds)}` }; });
    // Self-contained: it applies once (whatever R6 did), then previews and applies again — the second is a
    // true no-op on its own terms, so this row no longer depends on the row before it.
    await row("R7", "TWIN", "route INVERSE: without expectedPeople, a correct roster previews and applies with counts shown; a repeat is a true no-op",
      async () => { const once = async () => { const p = await post({ mode: "preview", workbookBase64: full });
          if (p.status !== 200) return { p };
          return { p, a: await post({ mode: "apply", workbookBase64: full, previewToken: p.body.previewToken, confirmation: "UID1723-APPLY-v1" }) }; };
        const first = await once(); const second = await once();
        const ok = [first, second].every((x) => x.p.status === 200 && x.p.body.readCounts?.people === 3 && x.a?.status === 200)
          && Array.isArray(second.a?.body.changedIds) && second.a.body.changedIds.length === 0;
        return { ok, detail: `first ${first.p.status}/${first.a?.status}; second changed ${JSON.stringify(second.a?.body.changedIds)}` }; });
    await row("R12", "DEFECT", "route: apply carries the operator's expected count — a different one is refused, nothing written",
      async () => { const p = await post({ mode: "preview", workbookBase64: full, expectedPeople: 3 });
        if (p.status !== 200) return { ok: false, detail: `preview HTTP ${p.status} ${p.body.code || ""}` };
        return refused({ mode: "apply", workbookBase64: full, expectedPeople: 2, previewToken: p.body.previewToken, confirmation: "UID1723-APPLY-v1" }, 409, "RECONCILIATION_COUNT_MISMATCH"); });
    await row("R12b", "DEFECT", "route: an apply that drops the expected count its preview checked is refused, nothing written",
      async () => { const p = await post({ mode: "preview", workbookBase64: full, expectedPeople: 3 });
        if (p.status !== 200) return { ok: false, detail: `preview HTTP ${p.status} ${p.body.code || ""}` };
        return refused({ mode: "apply", workbookBase64: full, previewToken: p.body.previewToken, confirmation: "UID1723-APPLY-v1" }, 409, "RECONCILIATION_EXPECTED_CHANGED"); });
    await row("R13", "DEFECT", "route: the preview echoes the expected count it checked",
      async () => { const p = await post({ mode: "preview", workbookBase64: full, expectedPeople: 3 }); return { ok: p.status === 200 && p.body.expectedPeople === 3, detail: `HTTP ${p.status}; echoed ${p.body.expectedPeople}` }; });
    // The shipped client, end to end against this server: --expected-people reaches the request, a count
    // refusal is shown with its reason and per-sheet counts, and a matching count yields the ledger.
    const clientRun = async (expectedPeople) => { const printed = [];
      try { const ledger = await client.runReconciliationPreview({ origin: base, allowInsecureLoopback: true, workbookPath: wbFile, expectedPeople,
        credentialsProvider: async () => ({ email: "admin@uid-reader.test", password }), output: (value) => printed.push(String(value)) });
        return { ledger, printed }; } catch (error) { return { error, printed }; } };
    await row("R14", "DEFECT", "client end to end: a wrong --expected-people is refused by the server, and the refusal shows its reason and per-sheet counts",
      async () => { const r = await clientRun(4); const shown = r.printed.join("\n");
        return { ok: r.error?.code === "PREVIEW_REFUSED" && /RECONCILIATION_COUNT_MISMATCH/.test(r.error.message) && /"sheets"/.test(shown) && /expected/.test(shown),
          detail: `${r.error?.code || "no refusal"}; printed ${shown.slice(0, 120).replace(/\s+/g, " ")}` }; });
    await row("R14t", "TWIN", "client end to end: the right --expected-people yields the ledger with the people read and the echoed count",
      async () => { const r = await clientRun(3); return { ok: r.ledger?.peopleRead === 3 && r.ledger?.expectedPeople === 3, detail: r.error ? `${r.error.code}` : `peopleRead ${r.ledger?.peopleRead}` }; });
    await row("R11", "REGRESSION", "route: the reader and every refusal made zero Odoo calls",
      async () => ({ ok: odooCalls === 0, detail: `odoo calls ${odooCalls}` }));
    return true;
  } finally {
    child.kill(); trap.close();
  }
}
let couldNotLook = false;
// --skip-http is a development convenience, never a result: a run without the route rows (the operator's
// inverse, R6, among them) exits 2 and says so, instead of reporting a clean pass over part of the matrix.
if (SKIP_HTTP) { console.log("SKIPPED route section (--skip-http) — route rows NOT run; this is not a full result"); couldNotLook = true; }
else if (!(await routeSection())) couldNotLook = true;

// ======================================= RESULT ===========================================================
fs.rmSync(scratch, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ subject: SUBJECT, results }, null, 2));
const by = (kind) => results.filter((r) => r.kind === kind);
console.log(`\nroster-reader matrix: ${results.length - failed.length}/${results.length} rows pass `
  + `(DEFECT ${by("DEFECT").filter((r) => r.ok).length}/${by("DEFECT").length}, TWIN ${by("TWIN").filter((r) => r.ok).length}/${by("TWIN").length}, REGRESSION ${by("REGRESSION").filter((r) => r.ok).length}/${by("REGRESSION").length})`
  + `${couldNotLook ? " — COULD NOT LOOK at the route section" : ""}`);
process.exit(couldNotLook ? 2 : failed.length ? 1 : 0);
