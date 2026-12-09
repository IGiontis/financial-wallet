import { describe, it, expect } from "vitest";
import { budgetMonth, limitState, lineRunsIn } from "./budgetMonth";
import { lineSpentThisMonth } from "../plannerPage/lineSpending";
import type { BudgetLine } from "../plannerPage/plannerUtils";
import type { Transaction } from "../../shared/types/IndexTypes";

// «Προϋπολογισμοί» (R30): one month of the Planner's limits. Every figure is
// worked out again by hand from the records below, and the month in progress
// is checked against the Planner's own figure — the two pages must agree.

const round2 = (n: number) => Math.round(n * 100) / 100;
// 7 December 2026, 10:00 — 25 days to go, today included (7…31).
const NOW = new Date(2026, 11, 7, 10);
const DECEMBER = new Date(2026, 11, 1);
const NOVEMBER = new Date(2026, 10, 1);

const tx = (categoryId: string, amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${Math.random()}`, userId: "u", amount, type: "expense", categoryId, date, description: "x", createdAt: date, updatedAt: date, ...over }) as Transaction;

const groceries: BudgetLine = { id: "g", label: "Σούπερ μάρκετ", amount: 320, kind: "expense", categoryIds: ["super", "bakery"] };
const coffee: BudgetLine = { id: "c", label: "Καφές & έξοδοι", amount: 200, kind: "expense", categoryIds: ["cafe"] };
const fuel: BudgetLine = { id: "f", label: "Βενζίνη", amount: 160, kind: "expense", categoryIds: ["fuel"] };
const misc: BudgetLine = { id: "m", label: "Διάφορα", amount: 100, kind: "expense" };
// Skiing, December to March, every year.
const ski: BudgetLine = { id: "s", label: "Σκι", amount: 150, kind: "expense", from: "2026-12", to: "2027-03", yearly: true, categoryIds: ["ski"] };
// An income line an older Planner left in storage.
const oldIncome: BudgetLine = { id: "i", label: "Μισθός", amount: 1500, kind: "income", categoryIds: ["salary"] };

const records = [
  // December
  tx("super", 30.5, new Date(2026, 11, 2)),
  tx("bakery", 15.39, new Date(2026, 11, 5)),
  tx("cafe", 55.54, new Date(2026, 11, 6)),
  tx("ski", 180, new Date(2026, 11, 4)),
  tx("other", 99, new Date(2026, 11, 3)),
  // A goal deposit filed under groceries is a transfer, not spending.
  tx("super", 500, new Date(2026, 11, 3), { isGoalTransaction: true, contributionType: "deposit" }),
  // November
  tx("super", 290, new Date(2026, 10, 10)),
  tx("cafe", 210, new Date(2026, 10, 20)),
  tx("fuel", 120, new Date(2026, 10, 25)),
];

describe("a month of limits", () => {
  it("adds up what each limit's categories took, and the month's total, the same by hand", () => {
    const month = budgetMonth([groceries, coffee, fuel, misc, ski, oldIncome], records, DECEMBER, NOW);
    const byId = new Map(month.rows.map((row) => [row.line.id, row]));

    // By hand, from the December records above.
    expect(byId.get("g")!.spent).toBe(round2(30.5 + 15.39)); // 45,89 — the goal deposit left out
    expect(byId.get("c")!.spent).toBe(55.54);
    expect(byId.get("f")!.spent).toBe(0);
    expect(byId.get("s")!.spent).toBe(180);

    expect(byId.get("g")!.left).toBe(round2(320 - 45.89)); // 274,11
    expect(byId.get("s")!.left).toBe(-30); // 30 past its 150

    // Totals: the rows added up, and the records added up another way.
    const handLimit = 320 + 200 + 160 + 150;
    const handSpent = round2(30.5 + 15.39 + 55.54 + 0 + 180);
    expect(month.limit).toBe(handLimit);
    expect(month.spent).toBe(handSpent);
    expect(month.left).toBe(round2(handLimit - handSpent));
    expect(round2(month.rows.reduce((s, r) => s + r.left, 0))).toBe(month.left);
  });

  it("gives the Planner's own figure for the month in progress, to the cent", () => {
    const lines = [groceries, coffee, fuel, ski];
    const month = budgetMonth(lines, records, DECEMBER, NOW);
    const planner = lineSpentThisMonth(lines, records, NOW);
    for (const row of month.rows) expect(row.spent).toBe(planner.get(row.line.id));
  });

  it("keeps the stored order, lists a line without categories apart, and leaves income lines out", () => {
    const month = budgetMonth([coffee, misc, groceries, oldIncome], records, DECEMBER, NOW);
    expect(month.rows.map((r) => r.line.id)).toEqual(["c", "g"]);
    expect(month.unmeasured.map((l) => l.id)).toEqual(["m"]);
  });

  it("shows a season only in its months", () => {
    expect(lineRunsIn(ski, DECEMBER)).toBe(true);
    expect(lineRunsIn(ski, new Date(2027, 2, 1))).toBe(true);
    expect(lineRunsIn(ski, new Date(2027, 3, 1))).toBe(false);
    expect(lineRunsIn(ski, NOVEMBER)).toBe(false);
    expect(lineRunsIn(ski, new Date(2027, 11, 1))).toBe(true); // next winter
    expect(lineRunsIn(groceries, NOVEMBER)).toBe(true);
    expect(budgetMonth([groceries, ski], records, NOVEMBER, NOW).rows.map((r) => r.line.id)).toEqual(["g"]);
  });

  it("says what is left a day only for this month, and only while something is left", () => {
    const month = budgetMonth([groceries, ski], records, DECEMBER, NOW);
    expect(month.daysLeft).toBe(25); // 7 to 31 December, both counted
    const g = month.rows.find((r) => r.line.id === "g")!;
    expect(g.perDay).toBe(round2(274.11 / 25)); // 10,96
    // Second way: spending that much every day uses exactly what is left.
    expect(Math.abs(g.perDay! * 25 - g.left)).toBeLessThan(0.13);
    expect(month.rows.find((r) => r.line.id === "s")!.perDay).toBeUndefined();

    const past = budgetMonth([groceries], records, NOVEMBER, NOW);
    expect(past.daysLeft).toBeUndefined();
    expect(past.rows[0].perDay).toBeUndefined();
    expect(past.rows[0].spent).toBe(290);
  });

  it("marks a limit near from 80% and over only past it", () => {
    expect(limitState(255.99, 320)).toBe("ok");
    expect(limitState(256, 320)).toBe("near");
    expect(limitState(320, 320)).toBe("near");
    expect(limitState(320.01, 320)).toBe("over");
    expect(limitState(0, 0)).toBe("ok");
    expect(limitState(5, 0)).toBe("over");
    const nov = budgetMonth([groceries, coffee, fuel], records, NOVEMBER, NOW);
    expect(nov.rows.map((r) => r.state)).toEqual(["near", "over", "ok"]); // 290/320, 210/200, 120/160
  });
});

// 2026-12-09, the owner's «μία γκρι ενότητα»: a limit that does not run in the
// month shown is listed under it, as coming or as over, so it can be changed or
// deleted — and it counts in none of the month's figures.
describe("limits that do not run in the month shown", () => {
  // Summer, June to September every year; a move, September to November 2026 only;
  // presents from February 2027 on.
  const summer: BudgetLine = { id: "su", label: "Διακοπές", amount: 400, kind: "expense", from: "2026-06", to: "2026-09", yearly: true, categoryIds: ["trip"] };
  const move: BudgetLine = { id: "mv", label: "Μετακόμιση", amount: 300, kind: "expense", from: "2026-09", to: "2026-11", categoryIds: ["boxes"] };
  const presents: BudgetLine = { id: "pr", label: "Δώρα", amount: 80, kind: "expense", from: "2027-02", categoryIds: ["gifts"] };

  it("in December: the summer comes again, the presents are still to come, the move is over", () => {
    const month = budgetMonth([groceries, summer, move, presents], records, DECEMBER, NOW);
    expect(month.elsewhere.map((e) => [e.line.id, e.status])).toEqual([
      ["su", "later"],
      ["mv", "ended"],
      ["pr", "later"],
    ]);
    // None of them in the month's rows or its total: only the groceries' 320.
    expect(month.rows.map((row) => row.line.id)).toEqual(["g"]);
    expect(month.limit).toBe(320);
  });

  it("in October the move is running, so it is a row, not in the list", () => {
    const month = budgetMonth([summer, move, presents], records, new Date(2026, 9, 1), NOW);
    expect(month.rows.map((row) => row.line.id)).toEqual(["mv"]);
    expect(month.elsewhere.map((e) => [e.line.id, e.status])).toEqual([
      ["su", "later"],
      ["pr", "later"],
    ]);
  });

  it("an income line an older Planner left is never listed", () => {
    expect(budgetMonth([oldIncome], records, DECEMBER, NOW).elsewhere).toEqual([]);
  });

  it("a yearly season that stopped after 2025 is over in December 2026", () => {
    const stopped: BudgetLine = { ...summer, id: "old", until: "2025-09" };
    expect(budgetMonth([stopped], records, DECEMBER, NOW).elsewhere.map((e) => e.status)).toEqual(["ended"]);
  });
});
