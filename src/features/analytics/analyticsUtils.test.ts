import { describe, it, expect } from "vitest";
import { amountTicks } from "../../shared/charts/chartTheme";
import {
  averageSavingsRate,
  monthPace,
  monthlyFlows,
  rangeStart,
  spendingDays,
  withinRange,
  monthShares,
  spendingWaterfall,
  WATERFALL_INCOME_ID,
  WATERFALL_LEFTOVER_ID,
  WATERFALL_SAVINGS_ID,
  WATERFALL_GOALS_ID,
} from "./analyticsUtils";
import { OTHER_CATEGORY_ID } from "../transactions/transactionInsights";
import { calculateMoneyLeft } from "../overview/overviewUtils";
import type { Transaction } from "../../shared/types/IndexTypes";

const tx = (overrides: Partial<Transaction> = {}): Transaction =>
  ({
    id: Math.random().toString(),
    userId: "u1",
    amount: 10,
    type: "expense",
    categoryId: "food",
    date: new Date("2026-03-10"),
    description: "Shop",
    createdAt: new Date("2026-03-10"),
    updatedAt: new Date("2026-03-10"),
    ...overrides,
  }) as Transaction;

const deposit = (amount: number, date: Date, goal = false) =>
  tx({ amount, type: "investment", isInvestmentTransaction: true, isGoalTransaction: goal, contributionType: "deposit", date });

const withdrawal = (amount: number, date: Date, goal = false) =>
  tx({ amount, type: "investment", isInvestmentTransaction: true, isGoalTransaction: goal, contributionType: "withdrawal", date });

// ─── Range ───────────────────────────────────────────────────────────────────

describe("rangeStart", () => {
  const now = new Date(2026, 7, 11); // 11 Aug 2026

  it("snaps to a month start and counts the current month as one of them", () => {
    expect(rangeStart("1m", now)).toEqual(new Date(2026, 7, 1)); // August alone
    expect(rangeStart("3m", now)).toEqual(new Date(2026, 5, 1)); // Jun, Jul, Aug
    expect(rangeStart("6m", now)).toEqual(new Date(2026, 2, 1));
    expect(rangeStart("12m", now)).toEqual(new Date(2025, 8, 1));
  });

  it("returns null for the whole history", () => {
    expect(rangeStart("all", now)).toBeNull();
  });
});

describe("withinRange", () => {
  it("keeps the boundary days at both ends", () => {
    const rows = [tx({ date: new Date(2026, 5, 1) }), tx({ date: new Date(2026, 4, 31) }), tx({ date: new Date(2026, 7, 11) }), tx({ date: new Date(2026, 7, 12) })];
    const kept = withinRange(rows, new Date(2026, 5, 1), new Date(2026, 7, 11));
    expect(kept).toHaveLength(2);
  });

  it("keeps everything when there is no lower bound", () => {
    const rows = [tx({ date: new Date(2020, 0, 1) }), tx({ date: new Date(2026, 7, 11) })];
    expect(withinRange(rows, null, new Date(2026, 7, 11))).toHaveLength(2);
  });
});

// ─── Monthly flows ───────────────────────────────────────────────────────────

describe("monthlyFlows", () => {
  const now = new Date(2026, 2, 20); // March 2026

  it("splits income, spending and transfers using the app's money model", () => {
    const rows = [
      tx({ amount: 2000, type: "income", date: new Date(2026, 2, 1) }),
      tx({ amount: 300, type: "expense", date: new Date(2026, 2, 5) }),
      deposit(500, new Date(2026, 2, 6)),
      deposit(100, new Date(2026, 2, 7), true),
      withdrawal(50, new Date(2026, 2, 8)),
    ];

    const [march] = monthlyFlows(rows, new Date(2026, 2, 1), now);

    expect(march.income).toBe(2050); // 2000 salary + 50 withdrawn back out
    expect(march.expenses).toBe(300); // transfers are not spending
    expect(march.invested).toBe(500);
    expect(march.goals).toBe(100);
    // Another goal's money, moved here, was put aside once already.
    const moved = tx({ type: "investment", isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit", amount: 70, fromGoalId: "g2" });
    expect(monthlyFlows([moved], new Date("2026-03-01"), new Date("2026-03-31"))[0].goals).toBe(0);
    expect(march.net).toBe(1750);
  });

  it("keeps empty months so a quiet stretch stays visible", () => {
    const rows = [tx({ amount: 40, date: new Date(2026, 0, 15) }), tx({ amount: 60, date: new Date(2026, 2, 15) })];
    const flows = monthlyFlows(rows, new Date(2026, 0, 1), now);

    expect(flows.map((f) => f.key)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(flows[1].expenses).toBe(0);
  });

  it("starts at the earliest transaction when no lower bound is given", () => {
    const rows = [tx({ amount: 40, date: new Date(2026, 1, 15) })];
    expect(monthlyFlows(rows, null, now).map((f) => f.key)).toEqual(["2026-02", "2026-03"]);
  });

  it("ignores transactions outside the window", () => {
    const rows = [tx({ amount: 40, date: new Date(2025, 11, 31) }), tx({ amount: 60, date: new Date(2026, 2, 1) })];
    const flows = monthlyFlows(rows, new Date(2026, 1, 1), now);
    expect(flows.reduce((s, f) => s + f.expenses, 0)).toBe(60);
  });

  it("still returns the current month when there is nothing at all", () => {
    expect(monthlyFlows([], null, now).map((f) => f.key)).toEqual(["2026-03"]);
  });
});

// ─── Cumulative ──────────────────────────────────────────────────────────────

// ─── Savings rate ────────────────────────────────────────────────────────────

describe("averageSavingsRate", () => {
  const now = new Date(2026, 1, 20);

  it("weights by income so a tiny month cannot swing it", () => {
    const rows = [
      // January: €2,000 in, €1,000 out → 50%
      tx({ amount: 2000, type: "income", date: new Date(2026, 0, 1) }),
      tx({ amount: 1000, date: new Date(2026, 0, 2) }),
      // February: €100 in, €100 out → 0%
      tx({ amount: 100, type: "income", date: new Date(2026, 1, 1) }),
      tx({ amount: 100, date: new Date(2026, 1, 2) }),
    ];

    // A plain mean of the two rates would be 25%; weighting gives 1000/2100.
    expect(averageSavingsRate(monthlyFlows(rows, new Date(2026, 0, 1), now))).toBeCloseTo(47.62, 1);
  });

  it("is undefined without any income", () => {
    expect(averageSavingsRate(monthlyFlows([tx({ amount: 50, date: new Date(2026, 1, 2) })], new Date(2026, 1, 1), now))).toBeUndefined();
  });
});

// ─── Category trend ──────────────────────────────────────────────────────────

// ─── Which days the money goes on ────────────────────────────────────────────

describe("spendingDays", () => {
  // March 2026: the 2nd and the 9th are Mondays, the 8th a Sunday.
  const at = (day: number, amount: number, over: Partial<Transaction> = {}) => tx({ amount, date: new Date(2026, 2, day), ...over });

  it("adds a day up, and finds the dearest one and the weekday that took the most", () => {
    const rows = [at(2, 25), at(2, 15), at(8, 60), at(9, 30), at(9, 0.5)];
    const days = spendingDays(rows);
    // Mondays 25 + 15 + 30,50 = 70,50; the one Sunday 60.
    expect(days.weekdayTotals).toEqual([70.5, 0, 0, 0, 0, 0, 60]);
    expect(days.busiest).toEqual({ weekday: 0, amount: 70.5 });
    // No Monday alone reaches the Sunday's 60, though Mondays took more.
    expect(days.dearest).toEqual({ date: new Date(2026, 2, 8), amount: 60 });
    // A second way: the week's seven come to all that was spent.
    expect(days.weekdayTotals.reduce((sum, n) => sum + n, 0)).toBe(monthlyFlows(rows, new Date(2026, 2, 1), new Date(2026, 2, 31))[0].expenses);
  });

  it("many small payments make a dearer day than one large", () => {
    expect(spendingDays([at(3, 50), at(4, 20), at(4, 20), at(4, 20)]).dearest).toEqual({ date: new Date(2026, 2, 4), amount: 60 });
  });

  it("of two equal days, the earlier, whatever order they come in", () => {
    for (const rows of [[at(5, 40), at(12, 40)], [at(12, 40), at(5, 40)]]) expect(spendingDays(rows).dearest?.date).toEqual(new Date(2026, 2, 5));
  });

  it("counts spending alone: no pay, no deposit, no move between cards", () => {
    const rows = [at(3, 900, { type: "income" }), deposit(700, new Date(2026, 2, 4)), deposit(500, new Date(2026, 2, 4), true), at(5, 300, { transferId: "m", transferPart: "out" } as Partial<Transaction>)];
    expect(spendingDays(rows)).toEqual({ weekdayTotals: [0, 0, 0, 0, 0, 0, 0], busiest: undefined, dearest: undefined });
    expect(spendingDays([...rows, at(6, 1)]).dearest).toEqual({ date: new Date(2026, 2, 6), amount: 1 });
  });

  it("keeps the cents", () => {
    const days = spendingDays(Array.from({ length: 10 }, () => at(2, 0.1)));
    expect([days.dearest?.amount, days.busiest?.amount, days.weekdayTotals[0]]).toEqual([1, 1, 1]);
  });
});

// ─── Pace ────────────────────────────────────────────────────────────────────

describe("monthPace", () => {
  const now = new Date(2026, 2, 10); // 10 March 2026

  it("runs both months as cumulative totals and stops today's line at today", () => {
    const rows = [
      tx({ amount: 20, date: new Date(2026, 2, 2) }),
      tx({ amount: 30, date: new Date(2026, 2, 5) }),
      tx({ amount: 100, date: new Date(2026, 1, 3) }),
      tx({ amount: 100, date: new Date(2026, 1, 20) }),
    ];

    const pace = monthPace(rows, now);

    expect(pace.points[1].current).toBe(20); // day 2
    expect(pace.points[4].current).toBe(50); // day 5, running
    expect(pace.points[9].current).toBe(50); // day 10 is today
    expect(pace.points[10].current).toBeNull(); // day 11 hasn't happened
    expect(pace.points[10].previous).toBe(100); // last month keeps going
  });

  it("spans the longer of the two months", () => {
    // March has 31 days, February 28 — the axis has to cover March.
    const pace = monthPace([], now);
    expect(pace.points).toHaveLength(31);
    expect(pace.points[30].previous).toBeNull();
  });

  it("compares like for like on the same day of the month", () => {
    const rows = [tx({ amount: 40, date: new Date(2026, 2, 3) }), tx({ amount: 100, date: new Date(2026, 1, 3) }), tx({ amount: 500, date: new Date(2026, 1, 25) })];

    const pace = monthPace(rows, now);

    expect(pace.currentTotal).toBe(40);
    expect(pace.previousToDate).toBe(100); // not the 600 the month finished on
    expect(pace.previousTotal).toBe(600);
  });
});

// ─── Waterfall ───────────────────────────────────────────────────────────────

describe("spendingWaterfall", () => {
  it("walks income down through the big categories to what is left", () => {
    const rows = [
      tx({ amount: 2000, type: "income", categoryId: "salary" }),
      tx({ amount: 600, categoryId: "rent" }),
      tx({ amount: 300, categoryId: "food" }),
    ];
    const steps = spendingWaterfall(rows);

    // The two ends are not categories: they need ids of their own, or the category lookup prints them as "Uncategorised".
    expect(steps.map((s) => s.id)).toEqual([WATERFALL_INCOME_ID, "rent", "food", WATERFALL_LEFTOVER_ID]);
    expect(steps.map((s) => s.balance)).toEqual([2000, 1400, 1100, 1100]);
    expect(steps[steps.length - 1].kind).toBe("result");
  });

  it("gathers everything past the limit into one step", () => {
    const rows = [
      tx({ amount: 1000, type: "income", categoryId: "salary" }),
      ...["a", "b", "c"].map((c) => tx({ amount: 100, categoryId: c })),
      tx({ amount: 30, categoryId: "d" }),
      tx({ amount: 20, categoryId: "e" }),
    ];
    const steps = spendingWaterfall(rows, 3);

    expect(steps.map((s) => s.id)).toEqual([WATERFALL_INCOME_ID, "a", "b", "c", OTHER_CATEGORY_ID, WATERFALL_LEFTOVER_ID]);
    expect(steps.find((s) => s.id === OTHER_CATEGORY_ID)!.amount).toBe(-50);
    expect(steps[steps.length - 1].balance).toBe(650);
  });

  it("ends below zero when the month did", () => {
    const rows = [tx({ amount: 100, type: "income", categoryId: "salary" }), tx({ amount: 250, categoryId: "rent" })];
    expect(spendingWaterfall(rows)[2].balance).toBe(-150);
  });
});

describe("monthShares", () => {
  const income = (amount: number) => tx({ amount, type: "income", categoryId: "salary" });
  const spent = (amount: number, categoryId = "rent") => tx({ amount, categoryId });
  const day = new Date(2026, 2, 5);
  const of = (rows: Transaction[]) => monthShares(spendingWaterfall(rows));
  const total = (list: number[]) => Math.round(list.reduce((sum, n) => sum + n, 0) * 100) / 100;

  it("shares out the income: spent, goals, investments, left", () => {
    expect(of([income(2000), spent(800), spent(400, "food"), deposit(300, day, true), deposit(200, day)])).toEqual({
      shares: [
        { kind: "expense", amount: 1200, percent: 60 },
        { kind: "goals", amount: 300, percent: 15 },
        { kind: "savings", amount: 200, percent: 10 },
        { kind: "left", amount: 300, percent: 15 },
      ],
      short: 0,
    });
  });

  it("more out than in: the whole is what went out, nothing is left, and it says how much more", () => {
    expect(of([income(1000), spent(900), deposit(300, day)])).toEqual({
      shares: [
        { kind: "expense", amount: 900, percent: 75 },
        { kind: "savings", amount: 300, percent: 25 },
      ],
      short: 200,
    });
  });

  it("the percentages make 100, each a point at most from its own, and the amounts make what there was", () => {
    for (let n = 1; n <= 300; n++) {
      const rows = [income(n * 13.37), spent(n * 3.11), spent(n * 1.7, "food"), deposit(((n * 7) % 40) + 0.33, day, true), deposit((n * 11) % 25, day)];
      const { shares, short } = of(rows);
      const out = total(rows.slice(1).map((r) => r.amount));
      const whole = Math.max(Math.round(rows[0].amount * 100) / 100, out);
      expect(shares.reduce((sum, s) => sum + s.percent, 0)).toBe(100);
      expect(Math.abs(total(shares.map((s) => s.amount)) - whole)).toBeLessThan(0.03);
      for (const s of shares) expect(Math.abs(s.percent - (s.amount / whole) * 100)).toBeLessThan(1.01);
      expect(Math.abs(short - Math.max(out - rows[0].amount, 0))).toBeLessThan(0.03);
    }
  });

  it("nothing at all: no shares", () => {
    expect(of([])).toEqual({ shares: [], short: 0 });
  });
});

// The waterfall, the months' own nets and the Overview's money left all answer "what was left", so they must agree.

describe("spendingWaterfall — left over means what the months and the Overview mean", () => {
  const salary = (amount: number) => tx({ amount, type: "income", categoryId: "salary" });
  const spend = (amount: number, categoryId = "rent") => tx({ amount, categoryId });
  const last = (steps: ReturnType<typeof spendingWaterfall>) => steps[steps.length - 1];
  /** The months' answer: what was kept, less what was invested. */
  const monthsLeft = (rows: Transaction[]) => round(monthlyFlows(rows, null, new Date(2026, 2, 31)).reduce((sum, m) => sum + m.kept - m.invested, 0));
  const round = (n: number) => Math.round(n * 100) / 100;

  it("takes what went into goals off before the last bar", () => {
    // 2,000 in, 1,200 spent, 500 into a goal: 300 left.
    const rows = [salary(2000), spend(800), spend(400, "food"), deposit(500, new Date(2026, 2, 5), true)];
    const steps = spendingWaterfall(rows);

    expect(steps.map((s) => s.id)).toEqual([WATERFALL_INCOME_ID, "rent", "food", WATERFALL_GOALS_ID, WATERFALL_LEFTOVER_ID]);
    expect(steps.find((s) => s.id === WATERFALL_GOALS_ID)).toMatchObject({ amount: -500, balance: 300, kind: "goals" });
    expect(last(steps).balance).toBe(300);
  });

  it("keeps a goal's money and an investment's apart, each its own step, adding up as before", () => {
    // 2,000 in, 1,200 spent, 300 to a goal, 200 invested: 300 left.
    const rows = [salary(2000), spend(800), spend(400, "food"), deposit(300, new Date(2026, 2, 5), true), deposit(200, new Date(2026, 2, 5))];
    const steps = spendingWaterfall(rows);

    expect(steps.map((s) => s.id)).toEqual([WATERFALL_INCOME_ID, "rent", "food", WATERFALL_GOALS_ID, WATERFALL_SAVINGS_ID, WATERFALL_LEFTOVER_ID]);
    expect(steps.find((s) => s.id === WATERFALL_GOALS_ID)).toMatchObject({ amount: -300, balance: 500, kind: "goals" });
    expect(steps.find((s) => s.id === WATERFALL_SAVINGS_ID)).toMatchObject({ amount: -200, balance: 300, kind: "savings" });
    expect(last(steps).balance).toBe(300);
    // The month says the same, a second way.
    expect(monthlyFlows(rows, new Date(2026, 2, 1), new Date(2026, 2, 31))[0]).toMatchObject({ goals: 300, invested: 200 });
    expect(monthsLeft(rows)).toBe(last(steps).balance);
  });

  it("counts what was withdrawn as income, like every other screen", () => {
    const rows = [salary(1000), spend(700), withdrawal(250, new Date(2026, 2, 6))];
    const steps = spendingWaterfall(rows);

    expect(steps[0]).toMatchObject({ id: WATERFALL_INCOME_ID, amount: 1250 });
    expect(last(steps).balance).toBe(550);
  });

  it("lands on the months' figure and the Overview's money left, whatever the month did", () => {
    const months: Transaction[][] = [
      [salary(2000), spend(800), spend(400, "food"), deposit(500, new Date(2026, 2, 5), true)],
      [salary(2000), spend(800), deposit(200, new Date(2026, 2, 5)), deposit(100, new Date(2026, 2, 5), true), withdrawal(50, new Date(2026, 2, 6))],
      [salary(1000), spend(1500), deposit(300, new Date(2026, 2, 5))], // short
      [withdrawal(600, new Date(2026, 2, 6)), spend(120.35, "food"), spend(79.65, "fuel")],
      [salary(1234.56), ...["a", "b", "c", "d", "e", "f", "g", "h"].map((c, i) => spend(10.1 * (i + 1), c)), deposit(33.33, new Date(2026, 2, 7), true)],
    ];

    for (const rows of months) {
      const left = last(spendingWaterfall(rows)).balance;
      expect(left).toBe(monthsLeft(rows));
      expect(left).toBe(round(calculateMoneyLeft(rows)));
    }
  });

  it("walks down to its own last bar: income less every step", () => {
    const rows = [salary(2000), spend(800), spend(400, "food"), spend(90, "fuel"), deposit(200, new Date(2026, 2, 5)), deposit(100, new Date(2026, 2, 5), true), withdrawal(50, new Date(2026, 2, 6))];
    const steps = spendingWaterfall(rows, 2);
    const taken = steps.slice(1, -1).reduce((sum, s) => sum + s.amount, 0);

    expect(round(steps[0].amount + taken)).toBe(last(steps).balance);
    // Each bar starts where the one before it ended.
    for (let i = 1; i < steps.length - 1; i++) expect(steps[i].balance).toBe(round(steps[i - 1].balance + steps[i].amount));
  });

  it("does not care how the categories are folded or in what order the records come", () => {
    const rows = [salary(2000), ...["a", "b", "c", "d"].map((c, i) => spend(100 + i, c)), deposit(250, new Date(2026, 2, 5), true), withdrawal(40, new Date(2026, 2, 6))];

    const reference = last(spendingWaterfall(rows)).balance;
    for (const limit of [1, 2, 6]) expect(last(spendingWaterfall(rows, limit)).balance).toBe(reference);
    expect(last(spendingWaterfall([...rows].reverse())).balance).toBe(reference);
  });

  it("shows no goals step in a month nothing went into one", () => {
    const steps = spendingWaterfall([salary(2000), spend(600)]);
    expect(steps.some((s) => s.id === WATERFALL_SAVINGS_ID)).toBe(false);
    expect(last(steps).balance).toBe(1400);
  });

  it("reports how far short a month ran", () => {
    const rows = [salary(1000), spend(900), deposit(300, new Date(2026, 2, 5))];
    expect(last(spendingWaterfall(rows)).balance).toBe(-200);
    expect(monthsLeft(rows)).toBe(-200);
  });
});

// ─── Committed against free ──────────────────────────────────────────────────

describe("amountTicks", () => {
  it("steps by tens when the month is small", () => {
    // The point of the whole thing: round hundreds squash a €40 month into the
    // bottom of the first band.
    expect(amountTicks(40)).toEqual([0, 10, 20, 30, 40]);
    expect(amountTicks(43)).toEqual([0, 10, 20, 30, 40, 50]);
  });

  it("steps by hundreds when the month is large", () => {
    expect(amountTicks(2400)).toEqual([0, 500, 1000, 1500, 2000, 2500]);
  });

  it("keeps the count near the target at any scale", () => {
    for (const max of [3, 17, 90, 640, 5200, 48000]) {
      const ticks = amountTicks(max);
      expect(ticks.length).toBeLessThanOrEqual(7);
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max);
      expect(ticks[0]).toBe(0);
    }
  });

  it("survives an empty chart", () => {
    expect(amountTicks(0)).toEqual([0]);
    expect(amountTicks(Number.NaN)).toEqual([0]);
  });
});
