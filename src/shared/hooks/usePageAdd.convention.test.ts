import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The floating «+» opens the page's OWN add wherever the page has one (owner,
// 2026-11-27, R02 — on Έσοδα it opened a new transaction, because the page
// drew a «+» in its header and never told the floating one). A page that gives
// its header an add must register the same add with `usePageAdd`.

const SRC = join(__dirname, "..", "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });

/** Pages whose header add is registered elsewhere — each with its reason. */
const REGISTERED_ELSEWHERE: Record<string, string> = {
  // Drawn by GoalsPage and InvestmentsPage, which register their own add.
  "features/budget/components/GoalsWorkbench.tsx": "its pages register",
  // Its add IS a new transaction — what the floating «+» opens everywhere by default.
  "features/transactions/pages/TransactionPage.tsx": "the default add",
  "features/names/NamesPage.tsx": "its two pages register (PayeesTab, CategoryManager); the header wears what they did",
};

describe("the floating «+»", () => {
  it("is told the add of every page whose header has one", () => {
    const offenders = files(SRC)
      .filter((path) => {
        const text = readFileSync(path, "utf8");
        // Only the header's own tag counts: «onAdd» elsewhere in the file is some other add.
        const headers = text.match(/<PageHeader\b[\s\S]*?(?:\/>|>\s*\n)/g) ?? [];
        const headerAdd = headers.some((tag) => /\bonAdd=\{(?!\(\) => undefined\})/.test(tag));
        return headerAdd && !text.includes("usePageAdd(");
      })
      .map((path) => relative(SRC, path).replace(/\\/g, "/"))
      .filter((path) => !(path in REGISTERED_ELSEWHERE));
    expect(offenders).toEqual([]);
  });

  it("names only exceptions that still exist", () => {
    for (const path of Object.keys(REGISTERED_ELSEWHERE)) {
      expect(statSync(join(SRC, path)).isFile(), path).toBe(true);
    }
  });
});
