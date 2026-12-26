import { describe, it, expect } from "vitest";
import type { Transaction } from "../../shared/types/IndexTypes";
import { monthlyFlows, type MonthlyFlow } from "./analyticsUtils";
import { firstRecordMonth, hasLastYear, lastYearWindow, percentChange, periodTotals } from "./dashboardUtils";

const month = (y: number, m: number) => new Date(y, m - 1, 1);

// The twelve months of the design (Oct 2025 – Sep 2026), income and spending.
const INCOME = [1800, 1800, 3600, 1800, 1950, 1800, 2700, 1800, 2700, 1800, 1800, 2000];
const EXPENSES = [1520, 1460, 2240, 1610, 1380, 1450, 1790, 1420, 1560, 1840, 2310, 1540];
const flows: MonthlyFlow[] = INCOME.map((income, i) => ({
  key: `m${i}`,
  start: month(2025, 10 + i),
  income,
  expenses: EXPENSES[i],
  fromGoals: 0,
  invested: 0,
  goals: 0,
  net: income - EXPENSES[i],
  kept: income - EXPENSES[i],
}));

describe("the four totals", () => {
  it("adds the year up: 25.550 in, 20.120 out, 5.430 kept, 21,25%", () => {
    const totals = periodTotals(flows);
    // By hand: 7 × 1.800 + 3.600 + 1.950 + 2 × 2.700 + 2.000 = 25.550.
    expect(7 * 1800 + 3600 + 1950 + 2 * 2700 + 2000).toBe(25550);
    expect(totals.income).toBe(25550);
    expect(totals.expenses).toBe(20120);
    expect(totals.net).toBe(5430);
    expect(totals.rate).toBe(21.25); // 5.430 / 25.550
  });

  it("has no rate without income", () => {
    expect(periodTotals([{ ...flows[0], income: 0, net: -1520 }]).rate).toBeUndefined();
  });
});

describe("last year", () => {
  it("is the same months a year back, and this month only up to the same day", () => {
    expect(lastYearWindow(month(2026, 4), new Date(2026, 8, 30, 10, 0))).toEqual({ from: month(2025, 4), to: new Date(2025, 8, 30) });
  });

  it("takes 29 February to the 28th", () => {
    expect(lastYearWindow(month(2024, 1), new Date(2024, 1, 29))!.to).toEqual(new Date(2023, 1, 28));
  });

  it("does not exist for everything on record", () => {
    expect(lastYearWindow(null, new Date(2026, 8, 30))).toBeUndefined();
  });

  it("only counts when the records reach back to its first month", () => {
    const window = lastYearWindow(month(2026, 4), new Date(2026, 8, 30))!;
    expect(hasLastYear(window, month(2025, 3))).toBe(true);
    expect(hasLastYear(window, month(2025, 4))).toBe(true);
    expect(hasLastYear(window, month(2025, 5))).toBe(false);
    expect(hasLastYear(window, undefined)).toBe(false);
  });

  it("finds the first month on record", () => {
    const tx = (date: Date) => ({ date }) as Transaction;
    expect(firstRecordMonth([tx(new Date(2026, 2, 14)), tx(new Date(2025, 10, 3)), tx(new Date(2026, 0, 1))])).toEqual(month(2025, 11));
    expect(firstRecordMonth([])).toBeUndefined();
  });

  it("compares a cut-off month fairly: last year's October only to the 5th", () => {
    const records = [
      { id: "a", date: new Date(2025, 9, 3), amount: 100, type: "expense" },
      { id: "b", date: new Date(2025, 9, 20), amount: 900, type: "expense" },
    ] as unknown as Transaction[];
    const window = lastYearWindow(month(2026, 10), new Date(2026, 9, 5))!;
    const lastYear = monthlyFlows(records.filter((r) => (r.date as unknown as Date) <= window.to), window.from, window.to);
    expect(lastYear.map((f) => f.expenses)).toEqual([100]);
  });

  it("says the change in percent, one decimal, and nothing from zero", () => {
    expect(percentChange(25550, 24900)).toBe(2.6); // 650 / 24.900
    expect(percentChange(20120, 20470)).toBe(-1.7); // −350 / 20.470
    expect(percentChange(100, 0)).toBeUndefined();
    expect(percentChange(100, -50)).toBeUndefined();
  });
});
