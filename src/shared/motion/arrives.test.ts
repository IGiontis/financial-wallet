import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// [motion:arrival]: on the Overview and Statistics every chart is drawn and every figure counts up.
const SRC = join(__dirname, "..", "..");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");
const sources = readdirSync(SRC, { recursive: true })
  .map((file) => String(file).replace(/\\/g, "/"))
  .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"));

/** Amounts that rightly stand still, each with why. */
const STILL: Record<string, string> = {
  "features/analytics/components/CategoryTrendCard.tsx": "the rows of the category picker's window",
  "features/overview/components/CashFlowChart.tsx": "the chart's tooltip",
};

describe("the Overview and Statistics arrive", () => {
  it("the two pages, and only they, are inside <Arrival>", () => {
    const inside = [...read("lib/router.tsx").matchAll(/<Arrival>\s*<(\w+)/g)].map((m) => m[1]);
    expect(inside).toEqual(["OverviewPage", "AnalyticsPage"]);
    expect(sources.filter((file) => /<Arrival>/.test(read(file)))).toEqual(["lib/router.tsx"]);
  });

  it("every Recharts bar and line is drawn by useDrawnChart", () => {
    const charts = sources.filter((file) => /from "recharts"/.test(read(file)) && /<(Bar|Line|Area)\s/.test(read(file)));
    expect(charts.length).toBeGreaterThan(5);
    const count = (file: string, what: RegExp) => [...read(file).matchAll(what)].length;
    expect(charts.filter((file) => count(file, /<(Bar|Line|Area)\s/g) !== count(file, /\{\.\.\.arriving\}/g))).toEqual([]);
    expect(charts.filter((file) => !/<ResponsiveContainer ref=\{box\}/.test(read(file)))).toEqual([]);
  });

  it("no amount of the two pages is written bare", () => {
    const pages = sources.filter((file) => /^features\/(overview|analytics)\//.test(file) && !(file in STILL));
    const bare = pages.flatMap((file) =>
      [...read(file).matchAll(/<(?:span|p|dd|div|strong)\b[^<]*>\s*\{formatCurrency\([^{}]*\)\}/g)].map((m) => `${file} :: ${m[0].replace(/\s+/g, " ").slice(-70)}`),
    );
    expect(bare).toEqual([]);
  });
});
