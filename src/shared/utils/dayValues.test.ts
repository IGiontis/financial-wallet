import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The app's one rule for "a day" (dates.ts). `toISOString()` cut to a day reads it in UTC, in Greece the day BEFORE; `new
// Date("yyyy-MM-dd")` is UTC midnight, a day early west of Greenwich. Neither may appear in app code outside dates.ts; a
// whole-moment `toISOString()` (a key, a reading's `at`) is fine.

const SRC = join(__dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const RULES: { what: string; pattern: RegExp }[] = [
  { what: "toISOString() cut to a day — use toISODay()", pattern: /toISOString\(\)\s*\.\s*(slice|substring|substr|split)\s*\(/ },
  { what: "new Date(<form value>) — use dayToDate()/parseISODay()", pattern: /new Date\(\s*(formik\.)?values\.\w+\s*\)/ },
  { what: "new Date(iso) on a day string — use dayToDate()/parseISODay()", pattern: /new Date\(\s*iso\w*\s*\)/ },
];

describe("a day is read and written one way (dates.ts)", () => {
  it("no app file reads or writes a day through UTC", () => {
    const found: string[] = [];
    for (const path of files(SRC)) {
      const name = relative(SRC, path).replace(/\\/g, "/");
      if (name === "shared/utils/dates.ts") continue;
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, index) => {
          for (const rule of RULES) if (rule.pattern.test(line)) found.push(`${name}:${index + 1} ${rule.what}`);
        });
    }
    expect(found).toEqual([]);
  });

  it("the rules catch what they are meant to", () => {
    const hit = (line: string) => RULES.some((rule) => rule.pattern.test(line));
    expect(hit(`return firestoreToDate(value).toISOString().split("T")[0];`)).toBe(true);
    expect(hit(`const d = date.toISOString().slice(0, 10);`)).toBe(true);
    expect(hit(`date: new Date(values.date),`)).toBe(true);
    expect(hit(`date: new Date(formik.values.date),`)).toBe(true);
    expect(hit(`format(new Date(iso), "dd/MM/yyyy")`)).toBe(true);
    expect(hit(`<time dateTime={now.toISOString()}>`)).toBe(false);
    expect(hit(`at: new Date().toISOString(),`)).toBe(false);
  });
});
