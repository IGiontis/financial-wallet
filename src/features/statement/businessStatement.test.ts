import { describe, expect, it } from "vitest";
import { buildBusinessStatement, yearsWithClosings } from "./businessStatement";
import { closingFigures, forBusiness, monthByExpenseLine, monthSummary } from "../business/businessSummary";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// Every figure here is checked a second way: by hand in a comment, and against the
// Business page's own per-closing arithmetic (`closingFigures`) summed over the same closings.

const pharmacy: Business = {
  id: "b-ph",
  name: "Φαρμακείο",
  incomeLines: [
    { id: "till", name: "Ταμείο" },
    { id: "eopyy", name: "Συνταγές ΕΟΠΥΥ" },
  ],
  expenseLines: [
    { id: "stock", name: "Εμπορεύματα" },
    { id: "rent", name: "Ενοίκιο" },
    { id: "old", name: "Παλιά γραμμή", removed: true },
  ],
};
const market: Business = { id: "b-mk", name: "Λαϊκή", incomeLines: [{ id: "sales", name: "Πωλήσεις" }], expenseLines: [{ id: "stall", name: "Άδεια πάγκου" }] };
const NAMES = { unknownLine: "?", unnamed: "Άλλο έξοδο", unknownBusiness: "??" };

type E = Pick<BusinessEntry, "businessId" | "date" | "incomes" | "expenses">;
const closing = (businessId: string, date: Date, incomes: E["incomes"], expenses: E["expenses"]): E => ({ businessId, date, incomes, expenses });

const ENTRIES: E[] = [
  // October, pharmacy: in 100,10 + 50,20 = 150,30; out 80,05 + 0,10 + 0,20 (a one-off «Καφέδες» twice, two closings) …
  closing("b-ph", new Date(2026, 9, 3), [{ lineId: "till", amount: 100.1 }, { lineId: "eopyy", amount: 50.2 }], [{ lineId: "stock", amount: 80.05 }, { name: "Καφέδες", amount: 0.1 }]),
  closing("b-ph", new Date(2026, 9, 31, 23, 30), [{ lineId: "till", amount: 200 }], [{ name: " καφέδες ", amount: 0.2 }, { lineId: "old", amount: 10 }]),
  // November, pharmacy: rent 900 against 300 in — a loss of 600.
  closing("b-ph", new Date(2026, 10, 1), [{ lineId: "till", amount: 300 }], [{ lineId: "rent", amount: 900 }]),
  // November, the market.
  closing("b-mk", new Date(2026, 10, 15), [{ lineId: "sales", amount: 420.5 }], [{ lineId: "stall", amount: 20.5 }]),
  // Outside the period on both sides.
  closing("b-ph", new Date(2026, 8, 30, 23, 59), [{ lineId: "till", amount: 999 }], []),
  closing("b-ph", new Date(2026, 11, 1), [{ lineId: "till", amount: 999 }], []),
];
const FROM = new Date(2026, 9, 1);
const TO = new Date(2026, 10, 30, 23, 59, 59, 999);

const sumBy = (entries: E[]) =>
  entries.reduce((acc, e) => {
    const f = closingFigures(e);
    return { turnover: Math.round((acc.turnover + f.turnover) * 100) / 100, expenses: Math.round((acc.expenses + f.expenses) * 100) / 100 };
  }, { turnover: 0, expenses: 0 });

describe("buildBusinessStatement — one business", () => {
  const s = buildBusinessStatement(ENTRIES, [pharmacy, market], FROM, TO, "b-ph", NAMES);

  it("counts only that business and only the period's closings", () => {
    expect(s.days).toBe(3);
    // By hand: in 100,10 + 50,20 + 200 + 300 = 650,30; out 80,05 + 0,10 + 0,20 + 10 + 900 = 990,35; a loss of 340,05.
    expect(s.turnover).toBe(650.3);
    expect(s.expenses).toBe(990.35);
    expect(s.profit).toBe(-340.05);
    // A second way: the Business page's own arithmetic over the same three closings.
    const other = sumBy(ENTRIES.slice(0, 3));
    expect(s.turnover).toBe(other.turnover);
    expect(s.expenses).toBe(other.expenses);
  });

  it("lists the incomes by line, biggest first, adding up to the turnover", () => {
    expect(s.incomeLines.map((l) => [l.label, l.amount, l.count])).toEqual([
      ["Ταμείο", 600.1, 3],
      ["Συνταγές ΕΟΠΥΥ", 50.2, 1],
    ]);
    expect(Math.round(s.incomeLines.reduce((sum, l) => sum + l.amount, 0) * 100) / 100).toBe(s.turnover);
    expect(s.incomeLines.reduce((sum, l) => sum + l.share, 0)).toBeCloseTo(1, 10);
    expect(s.incomeLines[0].business).toBeUndefined();
  });

  it("groups one-offs by their name (case and spaces aside), keeps a removed line's name, and adds up to the expenses", () => {
    expect(s.expenseLines.map((l) => [l.label, l.amount, l.count])).toEqual([
      ["Ενοίκιο", 900, 1],
      ["Εμπορεύματα", 80.05, 1],
      ["Παλιά γραμμή", 10, 1],
      // 0,10 + 0,20 in whole cents: 0,30, not 0,30000000000000004.
      ["Καφέδες", 0.3, 2],
    ]);
    expect(Math.round(s.expenseLines.reduce((sum, l) => sum + l.amount, 0) * 100) / 100).toBe(s.expenses);
  });

  it("splits the period by month — 23:30 on the 31st is October's — and the months add up to the period", () => {
    expect(s.months.map((m) => [m.key, m.turnover, m.expenses, m.profit, m.days])).toEqual([
      // October: in 350,30, out 90,35 → +259,95 (by hand: 150,30 + 200; 80,05 + 0,10 + 0,20 + 10).
      ["2026-10", 350.3, 90.35, 259.95, 2],
      ["2026-11", 300, 900, -600, 1],
    ]);
    const back = s.months.reduce((acc, m) => ({ t: acc.t + Math.round(m.turnover * 100), e: acc.e + Math.round(m.expenses * 100), p: acc.p + Math.round(m.profit * 100) }), { t: 0, e: 0, p: 0 });
    expect(back).toEqual({ t: 65030, e: 99035, p: -34005 });
  });
});

describe("buildBusinessStatement — all of them", () => {
  const s = buildBusinessStatement(ENTRIES, [pharmacy, market], FROM, TO, undefined, NAMES);

  it("adds every business, and names the business on every line", () => {
    expect(s.days).toBe(4);
    // By hand: the pharmacy's 650,30 + the market's 420,50 = 1.070,80; 990,35 + 20,50 = 1.010,85; +59,95.
    expect(s.turnover).toBe(1070.8);
    expect(s.expenses).toBe(1010.85);
    expect(s.profit).toBe(59.95);
    const other = sumBy(ENTRIES.slice(0, 4));
    expect([s.turnover, s.expenses]).toEqual([other.turnover, other.expenses]);
    expect(s.incomeLines.map((l) => [l.label, l.business])).toEqual([
      ["Ταμείο", "Φαρμακείο"],
      ["Πωλήσεις", "Λαϊκή"],
      ["Συνταγές ΕΟΠΥΥ", "Φαρμακείο"],
    ]);
  });

  it("does not name the business when there is only one", () => {
    const one = buildBusinessStatement(ENTRIES, [pharmacy], FROM, TO, undefined, NAMES);
    expect(one.incomeLines.every((l) => l.business === undefined)).toBe(true);
  });

  it("says nothing was closed rather than inventing zeros", () => {
    const none = buildBusinessStatement(ENTRIES, [pharmacy, market], new Date(2025, 0, 1), new Date(2025, 11, 31, 23, 59, 59, 999), undefined, NAMES);
    expect(none).toMatchObject({ days: 0, turnover: 0, expenses: 0, profit: 0, incomeLines: [], expenseLines: [], months: [] });
  });
});

describe("the statement of a month against the Business page's month", () => {
  it("the same turnover, expenses, profit, days and expense lines, for each business and for all, over a year of invented closings", () => {
    let seed = 23;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const cent = (most: number) => (1 + Math.floor(rand() * most)) / 100;
    const year = Array.from({ length: 300 }, () => {
      const at = new Date(2026, Math.floor(rand() * 12), 1 + Math.floor(rand() * 31), rand() < 0.2 ? 0 : 23, rand() < 0.5 ? 0 : 59);
      const paid = () => (rand() < 0.3 ? { name: rand() < 0.5 ? "Καφέδες" : " καφεδες", amount: cent(900) } : { lineId: rand() < 0.5 ? "stock" : "old", amount: cent(40000) });
      return rand() < 0.6
        ? closing("b-ph", at, [{ lineId: "till", amount: cent(60000) }, { lineId: "eopyy", amount: cent(20000) }], [paid(), paid(), paid()])
        : closing("b-mk", at, [{ lineId: "sales", amount: cent(50000) }], rand() < 0.5 ? [] : [{ lineId: "stall", amount: cent(60000) }]);
    });
    let closings = 0;
    for (let month = 0; month < 12; month++)
      for (const id of ["b-ph", "b-mk", undefined]) {
        const mine = forBusiness(year, id);
        const s = buildBusinessStatement(year, [pharmacy, market], new Date(2026, month, 1), new Date(2026, month + 1, 0, 23, 59, 59, 999), id, NAMES);
        const { closings: held, ...page } = monthSummary(mine, new Date(2026, month, 1));
        expect({ turnover: s.turnover, expenses: s.expenses, profit: s.profit, days: s.days }).toEqual(page);
        const amounts = (rows: number[]) => rows.sort((a, b) => a - b);
        expect(amounts(s.expenseLines.map((l) => l.amount))).toEqual(amounts(monthByExpenseLine(mine, new Date(2026, month, 1)).map((l) => l.total)));
        expect(s.months.reduce((sum, m) => sum + m.days, 0)).toBe(page.days);
        if (!id) closings += held;
      }
    // Every closing fell in one month, the first and last minutes of each included.
    expect(closings).toBe(year.filter((e) => e.date.getFullYear() === 2026).length);
  });
});

describe("yearsWithClosings", () => {
  it("lists the years with closings and this one, newest first", () => {
    expect(yearsWithClosings([{ date: new Date(2024, 5, 1) }, { date: new Date(2026, 0, 1) }], new Date(2026, 11, 11))).toEqual([2026, 2024]);
  });
});
