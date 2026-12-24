import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Every list of choices is `SelectField` (R68): the browser's own looks and works differently on every device.

const SRC = join(__dirname, "..", "..");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"));

/** The code without its comments, which may still name a `<select>`. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const NATIVE = /<select\b|\btype=(?:"select"|\{\s*["'`]select["'`]\s*\})/;

describe("one kind of list to choose from", () => {
  it("reads the app's components", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("knows a native list when it sees one", () => {
    for (const native of ['<Input type="select">', "<select value={x}>", "<Input type={'select'}>"]) expect(NATIVE.test(code(native)), native).toBe(true);
    for (const fine of ["<SelectField options={o} />", "// replaced a <select>", '<Input type="text">']) expect(NATIVE.test(code(fine)), fine).toBe(false);
  });

  it("no component draws the browser's own", () => {
    expect(files.filter((f) => NATIVE.test(code(readFileSync(join(SRC, f), "utf8"))))).toEqual([]);
  });
});
