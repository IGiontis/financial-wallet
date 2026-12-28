import { describe, it, expect } from "vitest";
import { categoryOwners, keptOfLimit, lineMonthSpend, lineSpentThisMonth, spentByCategory } from "./lineSpending";
import { buildPlan, THIS_MONTH, type BudgetLine } from "./plannerUtils";
import type { Transaction } from "../../shared/types/IndexTypes";

// «Φαγητό 250 € τον μήνα», linked to the food categories: on the 19th of
// October, with 210 already spent, the plan takes 40 more from the rest of the
// month — not 13/31 of 250 — and the whole 250 from November on.

const round2 = (n: number) => Math.round(n * 100) / 100;
const NOW = new Date(2026, 9, 19, 10);

const tx = (categoryId: string, amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${Math.random()}`, userId: "u", amount, type: "expense", categoryId, date, description: "x", createdAt: date, updatedAt: date, ...over }) as Transaction;

const food = (over: Partial<BudgetLine> = {}): BudgetLine => ({ id: "food", label: "Φαγητό", amount: 250, kind: "expense", categoryIds: ["groceries", "dining"], ...over });

const october = [tx("groceries", 160, new Date(2026, 9, 3)), tx("dining", 50, new Date(2026, 9, 12)), tx("groceries", 30, new Date(2026, 8, 28)), tx("fuel", 70, new Date(2026, 9, 5))];

const planOf = (lines: BudgetLine[], horizon: number, transactions = october, skipIds = new Set<string>()) =>
  buildPlan({ bills: [], goals: [], incomes: [], lines, now: NOW, horizon, openingBalance: 1000, skipIds, actuals: { transactions, debts: [], overrides: {} } });

/** Every euro the walk took for the lines, a day at a time — the second way. */
const walked = (plan: ReturnType<typeof planOf>) => round2(Array.from(plan.daily.lineOut).reduce((sum, n) => sum + n, 0));

describe("what was spent, by category", () => {
  it("adds up real spending per category inside the window, and nothing outside it", () => {
    const spent = spentByCategory(october, new Date(2026, 9, 1), new Date(2026, 9, 31));
    expect(spent.get("groceries")).toBe(160);
    expect(spent.get("dining")).toBe(50);
    expect(spent.get("fuel")).toBe(70);
  });

  it("does not count a goal deposit as spending", () => {
    const transfer = tx("groceries", 200, new Date(2026, 9, 5), { isGoalTransaction: true, contributionType: "deposit" });
    expect(spentByCategory([...october, transfer], new Date(2026, 9, 1), new Date(2026, 9, 31)).get("groceries")).toBe(160);
  });

  it("gives each line with categories its month, and says nothing of one without", () => {
    const spent = lineSpentThisMonth([food(), { id: "fun", categoryIds: [] }, { id: "misc" }], october, NOW);
    // 160 + 50 in October; September's 30 is another month.
    expect(spent.get("food")).toBe(210);
    expect(spent.has("fun")).toBe(false);
    expect(spent.has("misc")).toBe(false);
  });

  it("knows which line has each category, the first one to claim it", () => {
    const owners = categoryOwners([food(), { id: "out", label: "Έξοδοι", categoryIds: ["dining", "bars"] }]);
    expect(owners.get("dining")).toEqual({ id: "food", label: "Φαγητό" });
    expect(owners.get("bars")).toEqual({ id: "out", label: "Έξοδοι" });
  });
});

describe("a limit in the plan", () => {
  it("charges the rest of this month what is left of it: 250 − 210 = 40", () => {
    const plan = planOf([food()], THIS_MONTH);
    const row = plan.rows.find((r) => r.id === "food")!;
    expect(row).toMatchObject({ total: -40, perMonth: -250, spent: 210 });
    // The second way: what the walk took, day by day, and what the balance ends on.
    expect(walked(plan)).toBe(40);
    expect(plan.endingBalance).toBe(960);
  });

  it("then the whole limit every month after: 40 + 3 × 250 to the end of January", () => {
    const plan = planOf([food()], 3);
    expect(plan.rows.find((r) => r.id === "food")!.total).toBe(-790);
    expect(walked(plan)).toBe(790);
  });

  it("charges nothing more once it is used up — what went over has left the bank already", () => {
    const over = [...october, tx("dining", 100, new Date(2026, 9, 18))];
    const plan = planOf([food()], THIS_MONTH, over);
    expect(plan.rows.find((r) => r.id === "food")).toMatchObject({ total: 0, spent: 310 });
    expect(walked(plan)).toBe(0);
  });

  it("leaves a line without categories as it was: its share of the days left", () => {
    const plain = planOf([food({ categoryIds: undefined })], THIS_MONTH);
    // 19 to 31 October is 13 days of 31.
    expect(plain.rows.find((r) => r.id === "food")!.total).toBe(-round2((250 * 13) / 31));
    expect(plain.rows.find((r) => r.id === "food")!.spent).toBeUndefined();
  });

  it("is not charged at all when switched off, whatever was spent", () => {
    const plan = planOf([food()], 3, october, new Set(["food"]));
    expect(plan.rows.find((r) => r.id === "food")!.total).toBe(0);
    expect(walked(plan)).toBe(0);
  });

  it("does not read this month's spending into a season that has not started", () => {
    // Skiing from December: October's spending under its categories is not its business.
    const ski = food({ id: "ski", from: "2026-12", to: "2027-03" });
    const plan = planOf([ski], 3);
    // December and January, the whole 250 each.
    expect(plan.rows.find((r) => r.id === "ski")!.total).toBe(-500);
    expect(walked(plan)).toBe(500);
    expect(plan.rows.find((r) => r.id === "ski")!.spent).toBeUndefined();
  });
});

describe("one line's month, category by category", () => {
  it("lists each of its categories, biggest first, a quiet one at zero", () => {
    const spend = lineMonthSpend(food({ categoryIds: ["groceries", "dining", "coffee"] }), october, NOW);
    expect(spend.byCategory).toEqual([
      { categoryId: "groceries", amount: 160, count: 1 },
      { categoryId: "dining", amount: 50, count: 1 },
      { categoryId: "coffee", amount: 0, count: 0 },
    ]);
  });

  it("adds up to what the limit is charged with this month — the same figure, to the cent", () => {
    const spend = lineMonthSpend(food(), october, NOW);
    expect(spend.total).toBe(round2(spend.byCategory.reduce((sum, row) => sum + row.amount, 0)));
    expect(spend.total).toBe(lineSpentThisMonth([food()], october, NOW).get("food"));
    expect(spend.total).toBe(210);
  });

  it("reads an earlier month on its own, and leaves out what is not the line's", () => {
    const september = lineMonthSpend(food(), october, new Date(2026, 8, 1));
    expect(september.total).toBe(30);
    expect(september.byCategory.map((r) => r.categoryId)).not.toContain("fuel");
  });
});

describe("how many times", () => {
  it("counts each spend in the month, and each counts toward the sum", () => {
    const twice = [...october, tx("groceries", 20, new Date(2026, 9, 15))];
    const spend = lineMonthSpend(food(), twice, NOW);
    expect(spend.byCategory).toEqual([
      { categoryId: "groceries", amount: 180, count: 2 },
      { categoryId: "dining", amount: 50, count: 1 },
    ]);
    // A second way: the records themselves, in the month and of the line's categories.
    expect(twice.filter((x) => x.date >= new Date(2026, 9, 1) && ["groceries", "dining"].includes(x.categoryId)).length).toBe(3);
  });
});

describe("what a limit still keeps (keptOfLimit)", () => {
  const kept = (over: Partial<Parameters<typeof keptOfLimit>[0]>) => keptOfLimit({ limit: 300, spent: 0, billsPaid: 0, billsToPay: 0, daysLeft: 30, daysCounted: 30, ...over });

  it("on the first day keeps all that is left, on the last one day's share, in months of 28 to 31 days", () => {
    for (const daysCounted of [28, 29, 30, 31]) {
      expect(kept({ daysCounted, daysLeft: daysCounted })).toBe(300);
      expect(kept({ daysCounted, daysLeft: daysCounted, spent: 0.01 })).toBe(299.99);
    }
    // 300 ÷ 28, ÷ 29, ÷ 30, ÷ 31.
    expect([28, 29, 30, 31].map((daysCounted) => kept({ daysCounted, daysLeft: 1 }))).toEqual([10.71, 10.34, 10, 9.68]);
    // On the last day with less than that left, what is left.
    expect(kept({ daysLeft: 1, spent: 296.5 })).toBe(3.5);
  });

  it("keeps nothing of a limit of zero, one used up or one passed", () => {
    expect(kept({ limit: 0 })).toBe(0);
    expect(kept({ limit: 0, spent: 12.4 })).toBe(0);
    expect(kept({ spent: 300 })).toBe(0);
    expect(kept({ spent: 300.01 })).toBe(0);
    expect(kept({ spent: 1000, daysLeft: 1 })).toBe(0);
  });

  it("holds to the cent", () => {
    expect(kept({ limit: 0.01 })).toBe(0.01);
    expect(kept({ limit: 0.01, daysLeft: 14 })).toBe(0); // 0,0047
    expect(kept({ limit: 0.01, daysLeft: 16 })).toBe(0.01); // 0,0053
    expect(kept({ limit: 99.99, spent: 33.33, daysLeft: 20 })).toBe(66.66); // both ways: 99,99 − 33,33 and 99,99 × 20 ÷ 30
    expect(kept({ limit: 0.3, spent: 0.1 })).toBe(0.2);
  });

  it("sets its bills apart, paid or not: only the rest is let go", () => {
    // 200 with a 60 € bill, 15 days of 30 to come: half of the 140 beside it, before it is paid and after.
    expect(kept({ limit: 200, billsToPay: 60, daysLeft: 15 })).toBe(70);
    expect(kept({ limit: 200, billsPaid: 60, spent: 60, daysLeft: 15 })).toBe(70);
    // One of 60 paid, one of 40 waiting: half of 100.
    expect(kept({ limit: 200, billsPaid: 60, spent: 60, billsToPay: 40, daysLeft: 15 })).toBe(50);
    // 90 more spent beside them: 10 are left.
    expect(kept({ limit: 200, billsPaid: 60, spent: 150, billsToPay: 40, daysLeft: 15 })).toBe(10);
  });

  it("keeps nothing beside bills as dear as the limit, or dearer", () => {
    for (const bills of [200, 200.01, 240]) {
      expect(kept({ limit: 200, billsToPay: bills })).toBe(0);
      expect(kept({ limit: 200, billsPaid: bills, spent: bills })).toBe(0);
    }
    expect(kept({ limit: 200, billsPaid: 120, spent: 120, billsToPay: 120 })).toBe(0);
  });

  it("is what a day's share, set aside once for each day to come, adds up to until the money runs out", () => {
    for (const daysCounted of [28, 29, 30, 31])
      for (const [limit, billsPaid, billsToPay, other] of [[300, 0, 0, 0], [300, 0, 0, 171.3], [333.33, 45.5, 0, 80], [250, 0, 99.99, 12.01], [80, 50, 40, 0], [120, 20, 30, 95]])
        for (let daysLeft = 1; daysLeft <= daysCounted; daysLeft++) {
          const free = limit - billsPaid - billsToPay;
          let purse = Math.max(free - other, 0);
          let aside = 0;
          for (let day = 0; day < daysLeft; day++) {
            const share = Math.min(Math.max(free, 0) / daysCounted, purse);
            aside += share;
            purse -= share;
          }
          expect(Math.abs(keptOfLimit({ limit, spent: billsPaid + other, billsPaid, billsToPay, daysLeft, daysCounted }) - aside)).toBeLessThan(0.0051);
        }
  });
});
