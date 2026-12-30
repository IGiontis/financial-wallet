// An Excel file (.xlsx), written by hand: a zip of small XML files, stored without compression. Real numbers and
// dates, so it opens the same whatever the computer's language, which a .csv does not (its separator and decimals follow it).

/** A cell: text, a number, a day, or nothing. */
export type Cell = string | number | Date | undefined;

export interface Column {
  title: string;
  /** In characters. */
  width: number;
  /** Two decimals. */
  money?: boolean;
}

export interface Sheet {
  name: string;
  columns: readonly Column[];
  rows: readonly (readonly Cell[])[];
}

const encoder = new TextEncoder();

/** Excel refuses a whole file for one of these: the control characters XML has no place for. */
// eslint-disable-next-line no-control-regex
const NOT_IN_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

const escapeXml = (text: string) => text.replace(NOT_IN_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** What one Excel cell can hold. */
const MAX_TEXT = 32_767;

/** Excel's own count of days: 1 January 1900 is 1, and it believes in a 29 February 1900. By the reader's calendar day. */
const excelDay = (date: Date) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(1899, 11, 30)) / 86_400_000);

const letter = (index: number) => String.fromCharCode(65 + index);

// The styles of `STYLES`, by their place in it.
const HEAD = 1;
const DAY = 2;
const MONEY = 3;

function cellXml(value: Cell, column: Column, ref: string, style?: number): string {
  if (value === undefined || value === "") return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : `<c r="${ref}" s="${DAY}"><v>${excelDay(value)}</v></c>`;
  if (typeof value === "number") return Number.isFinite(value) ? `<c r="${ref}"${column.money ? ` s="${MONEY}"` : ""}><v>${value}</v></c>` : "";
  // Text as text («inlineStr»): a name that begins with «=» is never a formula.
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${escapeXml(value.slice(0, MAX_TEXT))}</t></is></c>`;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_NS = "http://schemas.openxmlformats.org/package/2006";

const STYLES =
  `${XML}<styleSheet xmlns="${SHEET_NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>' +
  '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>';

/** The names Excel allows for a sheet: 31 characters, none of these. */
const sheetName = (name: string) => escapeXml(name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));

function sheetXml({ columns, rows }: Sheet, first: boolean): string {
  const last = letter(columns.length - 1);
  const lines = rows.map((row, i) => `<row r="${i + 2}">${row.map((cell, c) => cellXml(cell, columns[c], `${letter(c)}${i + 2}`)).join("")}</row>`);
  return (
    `${XML}<worksheet xmlns="${SHEET_NS}"><sheetViews><sheetView${first ? ' tabSelected="1"' : ""} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData><row r="1">${columns.map((c, i) => cellXml(c.title, c, `${letter(i)}1`, HEAD)).join("")}</row>${lines.join("")}</sheetData>` +
    `<autoFilter ref="A1:${last}${rows.length + 1}"/></worksheet>`
  );
}

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 1 January 1980, midnight: the zip's own first moment, so the same records give the same file. */
const ZIP_DATE = 0x21;

/** A zip of these files, stored as they are. */
function zip(files: readonly (readonly [string, string])[]): Uint8Array[] {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  let directorySize = 0;
  for (const [path, text] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    // The fields both headers share: version, flags (names in UTF-8), no compression, time, day, checksum, the two sizes, the name's length.
    const shared = new DataView(new ArrayBuffer(26));
    shared.setUint16(0, 20, true);
    shared.setUint16(2, 0x800, true);
    shared.setUint16(8, ZIP_DATE, true);
    shared.setUint32(10, crc32(data), true);
    shared.setUint32(14, data.length, true);
    shared.setUint32(18, data.length, true);
    shared.setUint16(22, name.length, true);
    const common = new Uint8Array(shared.buffer);

    const local = new Uint8Array([0x50, 0x4b, 3, 4, ...common, ...name]);
    parts.push(local, data);

    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    const entry = new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, ...common, ...new Uint8Array(tail.buffer), ...name]);
    directory.push(entry);
    directorySize += entry.length;
    at += local.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, at, true);
  return [...parts, ...directory, new Uint8Array(end.buffer)];
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** A workbook, each sheet a bold heading that stays in sight, filters on every column, then the rows. Their names must differ. */
export function buildXlsx(sheets: readonly Sheet[]): Blob {
  const main = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const files: [string, string][] = [
    [
      "[Content_Types].xml",
      `${XML}<Types xmlns="${PACKAGE_NS}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="${main}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${main}.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="${main}.styles+xml"/></Types>`,
    ],
    ["_rels/.rels", `${XML}<Relationships xmlns="${PACKAGE_NS}/relationships"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${XML}<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}"><sheets>${sheets.map((s, i) => `<sheet name="${sheetName(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    [
      "xl/_rels/workbook.xml.rels",
      `${XML}<Relationships xmlns="${PACKAGE_NS}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s, i === 0)]),
  ];
  return new Blob(zip(files) as BlobPart[], { type: XLSX_TYPE });
}
