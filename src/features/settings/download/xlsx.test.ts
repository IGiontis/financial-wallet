// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildXlsx, XLSX_TYPE, type Cell, type Column } from "./xlsx";

// Read back here by the zip's own directory, not by the code that wrote it.
const readZip = async (blob: Blob): Promise<Record<string, string>> => {
  const bytes = new Uint8Array(await new Response(blob).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const files: Record<string, string> = {};
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.slice(at + 46, at + 46 + nameLength));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files[name] = new TextDecoder().decode(bytes.slice(from, from + size));
    at += 46 + nameLength;
  }
  expect(at).toBe(end);
  return files;
};

const columns: Column[] = [{ title: "Ημέρα", width: 12 }, { title: "Τι", width: 20 }, { title: "Ποσό", width: 10, money: true }];
const sheetOf = async (rows: Cell[][]) => (await readZip(buildXlsx("Συναλλαγές", columns, rows)))["xl/worksheets/sheet1.xml"];

describe("buildXlsx", () => {
  it("is a workbook of one named sheet, every part of it valid XML", async () => {
    const blob = buildXlsx("Κινήσεις: 2026/12", columns, [[new Date(2026, 11, 18), "ΔΕΗ", -81.7]]);
    expect(blob.type).toBe(XLSX_TYPE);
    const files = await readZip(blob);
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    // The characters Excel refuses in a sheet's name are gone.
    expect(files["xl/workbook.xml"]).toContain('name="Κινήσεις  2026 12"');
  });

  it("writes a day as Excel counts it, whatever its hour, and an amount as a number", async () => {
    // 45000 is 15 March 2023, by Excel's own documentation of its serial days.
    const sheet = await sheetOf([[new Date(2023, 2, 15), "a", -81.7], [new Date(2023, 2, 15, 23, 59), "b", 1200]]);
    expect(sheet).toContain('<c r="A2" s="2"><v>45000</v></c>');
    expect(sheet).toContain('<c r="A3" s="2"><v>45000</v></c>');
    expect(sheet).toContain('<c r="C2" s="3"><v>-81.7</v></c>');
    expect(sheet).toContain('<c r="C3" s="3"><v>1200</v></c>');
    expect(sheet).toContain('<autoFilter ref="A1:C3"/>');
  });

  it("keeps text as text: no formula, no broken file", async () => {
    const sheet = await sheetOf([[undefined, '=1+1 <b>"Α & Β"</b>\u0007', undefined]]);
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;b&gt;&quot;Α &amp; Β&quot;&lt;/b&gt;</t></is></c>');
    expect(sheet).not.toContain("<f>");
    // Nothing known, nothing written.
    expect(sheet).not.toContain('r="A2"');
    expect(sheet).not.toContain('r="C2"');
  });
});
