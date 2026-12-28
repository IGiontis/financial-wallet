import { describe, it, expect } from "vitest";
import { addMonths, endOfMonth, getDaysInMonth } from "date-fns";
import { buildPlan, horizonEnd, MAX_HORIZON_MONTHS, THIS_MONTH, type BudgetLine, type PlanInput } from "./plannerUtils";
import { planMonths } from "./payCycles";
import { apportion, horizonForMonth, moneySoFar, monthFlows, monthRange, planMonth, rowsBetween } from "./planMonthView";
import { monthlySalary, undatedIncome } from "../../test/incomes";
import { computeBillStatus } from "../bills/billsUtils";
import type { Bill, Transaction } from "../../shared/types/IndexTypes";

// One calendar month, any up to the farthest a plan reaches. Each figure is checked a second way: against the plan's
// day-by-day walk, and against the same month read out of a longer plan.

const NOW = new Date(2026, 9, 23, 12);
const JAN = new Date(2026, 0, 1);
const cents = (n: number) => Math.round(n * 100) / 100;

const RENT = computeBillStatus({ id: "rent", userId: "u", name: "Rent", amount: 400, categoryId: "c", frequency: "monthly", dueDay: 1, isActive: true, anchorDate: JAN, createdAt: JAN, updatedAt: JAN } as Bill, [], NOW);
const OWN: BudgetLine = { id: "own", label: "Mine", amount: 300, kind: "expense" };

const planTo = (horizon: number, over: Partial<PlanInput> = {}) =>
  buildPlan({ bills: [RENT], goals: [], lines: [OWN], incomes: [monthlySalary(1450, 30)], openingBalance: 1000, horizon, now: NOW, actuals: { transactions: [], debts: [], overrides: {} }, ...over });

const NOV_2027 = new Date(2027, 10, 1);

describe("what the month already brought and took", () => {
  const OCT = new Date(2026, 9, 1);
  const record = (type: "income" | "expense", amount: number, date: Date, extra: Partial<Transaction> = {}) =>
    ({ id: `${type}-${amount}`, userId: "u", type, amount, categoryId: "c", description: "", date, createdAt: date, updatedAt: date, ...extra }) as Transaction;
  const salary = record("income", 1450.1, new Date(2026, 9, 20), { incomeId: "salary", incomeDue: "2026-10-30" });
  const gift = record("income", 850.2, new Date(2026, 9, 21));
  const shop = record("expense", 60.35, new Date(2026, 9, 1));

  it("is every record from the 1st to the end of today, the pay and the gift together", () => {
    const later = record("expense", 9.4, new Date(2026, 9, 23, 21));
    const others = [record("income", 7, new Date(2026, 8, 30, 23, 59)), record("expense", 5, new Date(2026, 9, 24))];
    expect(moneySoFar([salary, gift, shop, later, ...others], OCT, NOW)).toEqual({ in: 2300.3, out: 69.75 });
    expect([cents(1450.1 + 850.2), cents(60.35 + 9.4)]).toEqual([2300.3, 69.75]);
  });

  it("a move between one's own banks neither came nor went", () => {
    const move = { transferId: "m" };
    expect(moneySoFar([record("expense", 200, OCT, move), record("income", 200, OCT, move)], OCT, NOW)).toBeUndefined();
  });

  it("is nothing before the first record", () => {
    expect(moneySoFar([], OCT, NOW)).toBeUndefined();
  });

  it("is counted once: the pay that came is in the money you have, and no longer in what is to come", () => {
    // 1.000 before it; with it, 2.450,10 in hand and October's pay settled.
    const before = planTo(THIS_MONTH, { incomes: [monthlySalary(1450, 30, { start: "2026-10" })] });
    const after = planTo(THIS_MONTH, { openingBalance: 2450.1, incomes: [monthlySalary(1450, 30, { start: "2026-10" })], actuals: { transactions: [salary], debts: [], overrides: {} } });
    expect(planMonth(before, OCT)!.in).toBe(1450);
    expect(planMonth(after, OCT)!.in).toBe(0);
    expect(moneySoFar([salary], OCT, NOW)!.in).toBe(1450.1);
    // It ends where it would have, but for the ten cents more that came.
    expect(cents(after.endingBalance - before.endingBalance)).toBe(0.1);
  });
});

describe("the plan a month needs", () => {
  it("is the shortest window that reaches the month's last day", () => {
    const horizon = horizonForMonth(NOV_2027, NOW)!;
    expect(horizonEnd(horizon, NOW) >= endOfMonth(NOV_2027)).toBe(true);
    expect(horizonEnd(horizon - 1, NOW) < endOfMonth(NOV_2027)).toBe(true);
  });

  it("is this month's own for this month, and nothing past the longest window", () => {
    expect(horizonForMonth(new Date(2026, 9, 1), NOW)).toBe(THIS_MONTH);
    const { first, last } = monthRange(NOW);
    expect(first).toEqual(new Date(2026, 9, 1));
    expect(horizonForMonth(last, NOW)).toBe(MAX_HORIZON_MONTHS);
    expect(horizonForMonth(addMonths(last, 1), NOW)).toBeUndefined();
  });
});

describe("one month of the plan — November 2027", () => {
  const plan = planTo(horizonForMonth(NOV_2027, NOW)!);
  const month = planMonth(plan, NOV_2027)!;

  it("starts, takes in, gives out and ends as the month list's slice does", () => {
    const slice = planMonths(plan).find((s) => s.start.getTime() === NOV_2027.getTime())!;
    expect(month.slice).toEqual(slice);
    expect(cents(month.slice.carried + month.in - month.out)).toBe(month.slice.close);
    // By hand: 1,450 in on the 30th; 400 rent and 300 of one's own out.
    expect(month.in).toBe(1450);
    expect(month.out).toBe(700);
  });

  it("is drawn a day a point, every day of it, off the plan's daily walk", () => {
    expect(month.view.pointStep).toBe("day");
    expect(month.view.points).toHaveLength(getDaysInMonth(NOV_2027));
    expect(month.view.points[0].date).toEqual(NOV_2027);
    expect(month.view.points.at(-1)!.date).toEqual(new Date(2027, 10, 30));
    const offset = month.slice.from;
    month.view.points.forEach((p, i) => expect(p.balance).toBe(cents(plan.daily.balance[offset + i])));
    // The last day's balance is what the month ends with.
    expect(month.view.points.at(-1)!.balance).toBe(month.slice.close);
  });

  it("says its lowest day, and the line goes no lower", () => {
    const balances = month.view.points.map((p) => p.balance);
    expect(month.view.lowestBalance).toBe(Math.min(...balances));
    expect(month.view.points.find((p) => p.balance === month.view.lowestBalance)!.date).toEqual(month.view.lowestOn);
  });

  it("is the same month read out of a plan ten years long", () => {
    const long = planMonth(planTo(MAX_HORIZON_MONTHS), NOV_2027)!;
    expect([long.slice.carried, long.in, long.out, long.slice.close, long.slice.lowest]).toEqual([month.slice.carried, month.in, month.out, month.slice.close, month.slice.lowest]);
  });

  it("carries only the events inside it", () => {
    const events = month.view.points.flatMap((p) => p.events);
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(e.date >= NOV_2027 && e.date <= endOfMonth(NOV_2027)).toBe(true);
  });
});

describe("a month whose cents do not divide", () => {
  // 200 a month in with no day and 100 out, from 24 September: + 46,67 − 23,33 is 23,34, and the balance ends on 1.023,33.
  it("adds up all the same, its rows too: the stray cent is in what goes out", () => {
    const now = new Date(2026, 8, 24, 12);
    const plan = buildPlan({ bills: [], goals: [], lines: [{ ...OWN, amount: 100 }], incomes: [undatedIncome("spread", "Odd jobs", 200)], openingBalance: 1000, horizon: THIS_MONTH, now });
    const month = planMonth(plan, new Date(2026, 8, 1))!;
    expect([month.in, month.out, month.slice.close]).toEqual([46.67, 23.34, 1023.33]);
    expect(cents(1000 + month.in - month.out)).toBe(1023.33);
    expect(cents(month.rows.reduce((sum, row) => sum + row.total, 0))).toBe(23.33);
  });
});

describe("this month", () => {
  it("starts from today, with the money there is today", () => {
    const month = planMonth(planTo(THIS_MONTH), new Date(2026, 9, 1))!;
    expect(month.slice.carried).toBe(1000);
    expect(month.view.points[0].date.getDate()).toBe(23);
    expect(month.view.points).toHaveLength(31 - 23 + 1);
    expect(cents(month.slice.carried + month.in - month.out)).toBe(month.slice.close);
  });

  it("is undefined for a month the plan does not hold", () => {
    expect(planMonth(planTo(THIS_MONTH), NOV_2027)).toBeUndefined();
  });
});

describe("«Τα ποσά σου» for one month", () => {
  // A line with a limit running this month, an undated income, a goal — every kind of row.
  const LIMIT: BudgetLine = { id: "food", label: "Food", amount: 250, kind: "expense", categoryIds: ["groceries"] };
  const plan = planTo(MAX_HORIZON_MONTHS, { lines: [OWN, LIMIT], incomes: [monthlySalary(1450, 30), undatedIncome("room", "Room", 200)] });
  const inOf = (rows: { total: number }[]) => round2(rows.filter((r) => r.total > 0).reduce((sum, r) => sum + r.total, 0));
  const outOf = (rows: { total: number }[]) => round2(-rows.filter((r) => r.total < 0).reduce((sum, r) => sum + r.total, 0));
  const round2 = (n: number) => Math.round(n * 100) / 100;

  it("add up to the month's own in and out — this month, a month to come, and a far one", () => {
    for (const month of [new Date(2026, 9, 1), new Date(2026, 10, 1), NOV_2027]) {
      const m = planMonth(plan, month)!;
      // To the cent: the list under the tiles adds up to the tiles.
      expect(inOf(m.rows)).toBe(m.in);
      expect(outOf(m.rows)).toBe(m.out);
    }
  });

  it("charge a full month's line in a month to come, and the rent on its day", () => {
    const m = planMonth(plan, NOV_2027)!;
    const row = (id: string) => m.rows.find((r) => r.id === id)!;
    expect(row("own").total).toBe(-300);
    expect(row("food").total).toBe(-250);
    expect(row("room").total).toBe(200);
    expect(row("rent").total).toBe(-400);
    expect(row("rent").occurrences).toBe(1);
    expect(m.monthsCovered).toBe(1);
  });

  it("add up over every month of the window to each row's own window total", () => {
    // A second way: the rows' window totals, against the twelve-and-more months cut and added back.
    const months = planMonths(plan);
    for (const row of plan.rows) {
      const summed = round2(months.reduce((sum, s) => sum + rowsBetween(plan, s.from, s.to).find((r) => r.id === row.id)!.total, 0));
      expect(Math.abs(summed - row.total)).toBeLessThanOrEqual(0.01 * months.length);
    }
  });

  it("say this month is part of one: it starts today", () => {
    // 23 to 31 October: nine of its thirty-one days.
    expect(planMonth(plan, new Date(2026, 9, 1))!.monthsCovered).toBe(round2(9 / 31));
  });
});

describe("a limit's spending, month by month", () => {
  const LIMIT: BudgetLine = { id: "food", label: "Food", amount: 250, kind: "expense", categoryIds: ["groceries"] };
  const spentToday = { id: "t1", userId: "u", type: "expense", amount: 55, categoryId: "groceries", description: "x", date: new Date(2026, 9, 20), createdAt: new Date(2026, 9, 20), updatedAt: new Date(2026, 9, 20) } as Transaction;
  const plan = planTo(MAX_HORIZON_MONTHS, { lines: [LIMIT], actuals: { transactions: [spentToday], debts: [], overrides: {} } });

  it("says what this month has spent in this month only", () => {
    expect(planMonth(plan, new Date(2026, 9, 1))!.rows.find((r) => r.id === "food")!.spent).toBe(55);
  });

  it("starts every later month at nothing spent, the whole limit to come", () => {
    const november = planMonth(plan, new Date(2026, 10, 1))!.rows.find((r) => r.id === "food")!;
    expect(november.spent).toBeUndefined();
    expect(november.total).toBe(-250);
    // A second way: the window's own row still knows October's 55.
    expect(plan.rows.find((r) => r.id === "food")!.spent).toBe(55);
  });
});

describe("cents shared out so a list adds up", () => {
  it("gives the missing cent to the figure that lost most in the rounding", () => {
    // Two lines of 10 over 17 of 31 days: 5,4838… each, 10,9677 together — 10,97, not 10,96.
    const each = (10 * 17) / 31;
    expect(apportion([each, each], 10.97)).toEqual([5.49, 5.48]);
    expect(apportion([each, each], 10.97).reduce((a, b) => a + b, 0)).toBeCloseTo(10.97, 10);
  });

  it("leaves figures already in cents as they are", () => {
    expect(apportion([400, 300, 15.5], 715.5)).toEqual([400, 300, 15.5]);
  });
});

// Σ list = figure to the cent, and each list is checked a second way: the dated ones against the plan's own events, the
// lines against their monthly amount by hand, the two sides against what the month's balance moved by.
describe("the month's in and out, one by one", () => {
  const sum = (items: { amount: number }[]) => cents(items.reduce((total, item) => total + item.amount, 0));

  it("lists November 2027 by hand: the salary in; the rent and one's own out", () => {
    const plan = planTo(horizonForMonth(NOV_2027, NOW)!);
    const month = planMonth(plan, NOV_2027)!;
    const flows = monthFlows(month);
    expect(flows.in.map(({ label, amount, date }) => ({ label, amount, date }))).toEqual([{ label: expect.any(String), amount: 1450, date: new Date(2027, 10, 30) }]);
    expect(flows.in[0].kind).toBe("income");
    expect(flows.out.map(({ kind, label, amount }) => ({ kind, label, amount }))).toEqual([
      { kind: "bill", label: "Rent", amount: 400 },
      { kind: "line", label: "Mine", amount: 300 },
    ]);
    expect(flows.out[0].date).toEqual(NOV_2027);
    expect(flows.out[1].date).toBeUndefined();
    expect(sum(flows.in)).toBe(month.in);
    expect(sum(flows.out)).toBe(month.out);
  });

  it("gives this month, from today, the line's share of its days", () => {
    const plan = planTo(THIS_MONTH);
    const month = planMonth(plan, new Date(2026, 9, 1))!;
    const flows = monthFlows(month);
    // 23 to 31 October: 9 of October's 31 days of 300.
    const line = flows.out.find((item) => item.kind === "line")!;
    expect(Math.abs(line.amount - (300 * 9) / 31)).toBeLessThanOrEqual(0.01);
    expect(sum(flows.out)).toBe(month.out);
    expect(sum(flows.in)).toBe(month.in);
  });

  it("adds up to both figures in every month of two years of a busy plan, odd thirds and all", () => {
    const lines: BudgetLine[] = [
      { id: "food", label: "Food", amount: 100, kind: "expense" },
      { id: "fuel", label: "Fuel", amount: 77.77, kind: "expense" },
      { id: "kids", label: "Kids", amount: 33.33, kind: "expense" },
    ];
    const plan = planTo(24, { lines });
    for (const slice of planMonths(plan)) {
      const month = planMonth(plan, slice.start)!;
      const flows = monthFlows(month);
      expect(sum(flows.in)).toBe(month.in);
      expect(sum(flows.out)).toBe(month.out);
      // Second way: what came in less what went out is what the balance moved by.
      expect(cents(sum(flows.in) - sum(flows.out))).toBe(cents(slice.close - slice.carried));
      // The dated ones are the plan's own events inside the month, counted afresh.
      const inMonth = plan.events.filter((event) => event.date >= slice.start && event.date <= slice.end && event.amount !== 0);
      expect([...flows.in, ...flows.out].filter((item) => item.date).length).toBe(inMonth.length);
      // Every line is within a cent of its rate times the share of the month's days it runs.
      const share = slice.days / getDaysInMonth(slice.start);
      for (const line of lines) {
        const item = [...flows.in, ...flows.out].find((i) => i.label === line.label)!;
        expect(Math.abs(item.amount - line.amount * share)).toBeLessThanOrEqual(0.011);
      }
    }
  });
});

// The list must land on the tile even with no line to take the stray cent: amounts converted from another currency
// carry fractions of a cent, and the tile's figure is rounded once, as a whole.
describe("the month's list with fractions and no lines", () => {
  const D = (day: number) => new Date(2026, 10, day);
  const event = (label: string, amount: number, day: number) => ({ kind: amount > 0 ? "income" : "bill", label, amount, date: D(day), billId: amount < 0 ? label : undefined, oneOffId: amount > 0 ? label : undefined }) as never;
  const fake = (items: unknown[], figures: { in: number; out: number }) =>
    ({
      slice: { payEvents: [], items, from: 0, to: 29 },
      view: { start: D(1), stretches: [], rows: [] },
      in: figures.in,
      out: figures.out,
    }) as unknown as Parameters<typeof monthFlows>[0];
  const sum = (items: { amount: number }[]) => cents(items.reduce((total, item) => total + item.amount, 0));

  it("places the cents the rounding left over on the dated items themselves", () => {
    // 3 × 33.3367 = 100.01 as one figure; each rounded alone would print 33.34 × 3 = 100.02.
    const flows = monthFlows(fake([event("A", 33.3367, 3), event("B", 33.3367, 5), event("C", 33.3366, 9)], { in: 100.01, out: 0 }));
    expect(sum(flows.in)).toBe(100.01);
    expect(flows.in.map((i) => i.amount).sort()).toEqual([33.33, 33.34, 33.34]);
    // Second way: no item moved more than a cent from its own amount.
    for (const [k, raw] of [33.3367, 33.3367, 33.3366].entries()) expect(Math.abs(flows.in[k].amount - raw)).toBeLessThan(0.01 + 1e-9);
  });

  it("takes a cent off when the figure is less than the items rounded alone", () => {
    const flows = monthFlows(fake([event("Water", -5, 2), event("Power", -5, 20)], { in: 0, out: 9.99 }));
    expect(sum(flows.out)).toBe(9.99);
    expect(flows.out.map((i) => i.amount).sort()).toEqual([4.99, 5]);
    expect(flows.in).toEqual([]);
  });
});
