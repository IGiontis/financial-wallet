import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
/** The most lines a file of code may have: one subject, read in one go. */
const MOST = 700;

/** The files still over it, at the lines they have: they may only shrink, and leave the list once under (ROADMAP R152). */
const WAITING: Record<string, number> = {
  "firebase/firestore.ts": 1612,
  "features/bills/billsUtils.ts": 1581,
  "features/plannerPage/plannerUtils.ts": 1168,
  "features/transactions/pages/TransactionPage.tsx": 1018,
  "features/incomes/incomesUtils.ts": 1015,
  "features/settings/pages/SettingsPage.tsx": 901,
  "shared/types/IndexTypes.ts": 870,
  "features/debts/AddDebtModal.tsx": 766,
  "features/bills/AddBillModal.tsx": 760,
  "features/plannerPage/PlannerPage.tsx": 725,
};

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
    expect([...lines].filter(([path, count]) => count > (WAITING[path] ?? MOST)).map(([path, count]) => `${path}: ${count}`)).toEqual([]);
  });

  it("drops from the list a file that is under the limit", () => {
    expect(Object.keys(WAITING).filter((path) => (lines.get(path) ?? 0) <= MOST)).toEqual([]);
  });
});
