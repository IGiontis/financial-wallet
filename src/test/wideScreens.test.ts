import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Nothing stretched across a wide screen (R69). jsdom lays nothing out, so what is held here is where each thing takes its width from.

const read = (path: string) => readFileSync(join("src", path), "utf8");
const screens = (readdirSync("src", { recursive: true }) as string[]).map((path) => path.replace(/\\/g, "/")).filter((path) => path.endsWith(".tsx") && !path.includes(".test."));

/** Windows, menus and pickers: narrow already, so their search fills them. */
const HOLDS_ITS_SEARCH = ["features/analytics/components/CategoryTrendCard.tsx", "features/budget/components/GoalSpentFields.tsx", "features/categories/CategoryMultiPicker.tsx", "features/categories/CategoryPicker.tsx", "features/transactions/components/PayeeInput.tsx", "shared/components/SelectField.tsx"];

describe("a wide screen", () => {
  it("has no search field as wide as the page", () => {
    const whole = screens.filter((path) => [...read(path).matchAll(/<SearchInput[^>]*?\/>|<SearchInput[\s\S]*?\n\s*\/>/g)].some(([tag]) => /\sblock\b/.test(tag)));
    expect(whole.sort()).toEqual(HOLDS_ITS_SEARCH);
    expect(read("shared/components/css/SearchInput.module.css")).toMatch(/min-width: 768px\) \{\s*\.wrapper \{\s*max-width: 20rem;/);
  });

  it("sets long lists of short rows side by side", () => {
    for (const path of ["features/budget/components/css/GoalStacks.module.css", "features/budget/components/css/GoalsWorkbench.module.css"]) expect(read(path), path).toContain("WideColumns.module.css");
    for (const path of ["features/transactions/components/TransactionInsights.tsx", "features/analytics/components/IncomeSources.tsx"]) expect(read(path), path).toContain("columns.columns");
  });

  it("changes nothing on a phone: one column, whatever the least width asked", () => {
    const [base, wide] = read("shared/css/WideColumns.module.css").split("@media (min-width: 992px)");
    expect(base).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(wide).toContain("min(100%, var(--column-min, 24rem))");
  });
});
