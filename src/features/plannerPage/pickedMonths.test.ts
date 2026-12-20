import { describe, it, expect } from "vitest";
import { lineRanges, monthsBetween, type BudgetLine } from "./plannerUtils";
import { lineWhenLabel } from "./lineWhen";
import i18n from "../../i18n";

// R76: a yearly line whose months are picked one by one. Every figure worked out by hand first, then a second way.

const line = (extra: Partial<BudgetLine>): BudgetLine => ({ id: "l", label: "Ski", amount: 200, kind: "expense", ...extra });
// 2027 as a window: 1 January, 364 days on to 31 December.
const JAN_1 = new Date(2027, 0, 1);
const YEAR = 364;
const months = (l: BudgetLine, today = JAN_1, days = YEAR) => lineRanges(l, today, days).reduce((sum, r) => sum + monthsBetween(today, r.from, r.to), 0);

describe("a yearly line of months picked one by one", () => {
  const picked = line({ from: "2026-01", yearly: true, months: [0, 3, 10, 11] });

  it("runs in exactly those months, the ones that touch joined", () => {
    // Jan = days 0–30, Apr = 90–119, Nov–Dec = 304–364.
    expect(lineRanges(picked, JAN_1, YEAR)).toEqual([
      { from: 0, to: 30 },
      { from: 90, to: 119 },
      { from: 304, to: 364 },
    ]);
  });

  it("costs 4 × 200 = 800 over the year", () => {
    expect(months(picked) * picked.amount).toBeCloseTo(800, 6);
    // A second way: as many months as were picked.
    expect(picked.months!.length * picked.amount).toBe(800);
  });

  it("counts the same as a season stored as November – March", () => {
    const run = line({ from: "2026-11", to: "2027-03", yearly: true });
    const same = line({ from: "2026-01", yearly: true, months: [0, 1, 2, 10, 11] });
    expect(lineRanges(same, JAN_1, YEAR)).toEqual(lineRanges(run, JAN_1, YEAR));
    expect(months(same)).toBeCloseTo(5, 6);
  });

  it("stops after the last month of its last year", () => {
    const stops = line({ from: "2026-01", yearly: true, months: [0, 6], until: "2027-07" });
    expect(months(stops)).toBeCloseTo(2, 6);
    expect(lineRanges(stops, new Date(2028, 0, 1), 365)).toEqual([]);
  });

  it("does not run before it begins", () => {
    const later = line({ from: "2027-04", yearly: true, months: [0, 3, 10] });
    // January 2027 is before April 2027: only Apr and Nov.
    expect(months(later)).toBeCloseTo(2, 6);
  });

  it("is named by its months", async () => {
    await i18n.changeLanguage("en");
    expect(lineWhenLabel(picked, i18n.t, "en")).toBe("Jan, Apr, Nov, Dec · every year");
  });
});
