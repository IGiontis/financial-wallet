import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
/** The most lines a file of code may have: one subject, read in one go. */
const MOST = 700;

const code = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return code(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
const lines = new Map(code(SRC).map((path) => [relative(SRC, path).replace(/\\/g, "/"), readFileSync(path, "utf8").trimEnd().split("\n").length]));

describe("no file of code grows past what one can read", () => {
  it("sees the app's files", () => {
    expect(lines.size).toBeGreaterThan(300);
    expect(lines.has("features/bills/BillsPage.tsx")).toBe(true);
  });

  it(`keeps every file at ${MOST} lines or fewer — split it by subject, never raise the number`, () => {
    expect([...lines].filter(([, count]) => count > MOST).map(([path, count]) => `${path}: ${count}`)).toEqual([]);
  });
});
