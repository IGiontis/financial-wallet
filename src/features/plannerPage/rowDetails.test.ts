import { beforeAll, describe, expect, it } from "vitest";
import i18n from "../../i18n";
import type { BillWithStatus, InvestmentGoalWithStats } from "../../shared/types/IndexTypes";
import { buildPlan, type BudgetLine, type OneOff } from "./plannerUtils";
import { rowDates, rowFacts, rowGroup, rowShare } from "./rowDetails";

// What a row's sheet says, against the plan it is read from: its days add up to its total, a side's shares to the whole.

const now = new Date(2026, 8, 8);
const old = { userId: "u1", isActive: true, createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1) };
const bills = [{ ...old, id: "rent", name: "Rent", amount: 700, categoryId: "c", frequency: "monthly", dueDay: 15, anchorDate: new Date(2026, 0, 1), payments: [], currentPeriodKey: "2026-09", isPaidThisPeriod: false, monthlyEquivalent: 700 }] as unknown as BillWithStatus[];
const goals = [
  { ...old, id: "trip", name: "Trip", goalType: "targeted", targetAmount: 1200, remaining: 900, deadline: new Date(2027, 2, 15), totalSaved: 100, spentSoFar: 200, totalDeposited: 300, totalWithdrawn: 200 },
  { ...old, id: "each", name: "Each month", goalType: "targeted", targetPeriod: "monthly", targetAmount: 120, monthlyRequired: 120, totalSaved: 40 },
] as unknown as InvestmentGoalWithStats[];
const lines: BudgetLine[] = [{ id: "food", label: "Food", amount: 450, kind: "expense" }];
const oneOffs: OneOff[] = [{ id: "coupon", label: "Coupon", amount: 250, date: "2026-09-15", every: 3 }];
const plan = buildPlan({ bills, goals, lines, oneOffs, debts: [], owedToMe: [], incomes: [], skipIds: new Set<string>(), now, openingBalance: 5000, horizon: 6 } as unknown as Parameters<typeof buildPlan>[0]);
const row = (id: string) => plan.rows.find((r) => r.id === id)!;
const formatCurrency = (n: number) => n.toFixed(2);
const facts = (id: string, months = plan.monthsCovered) =>
  Object.fromEntries(rowFacts(row(id), { t: i18n.t, lang: "en", formatCurrency, goals, lines, events: plan.events, months, monthsLabel: "6", today: now }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a row's sheet", () => {
  it("the days of a bill, a goal and a one-off add up to the row's total", () => {
    for (const id of ["rent", "trip", "coupon"]) {
      const days = rowDates(row(id), plan.events);
      expect(days.length, id).toBeGreaterThan(1);
      expect(days.reduce((sum, d) => sum + d.amount, 0), id).toBeCloseTo(row(id).total, 1);
    }
  });

  it("the shares of one side add up to the whole, and a row switched off counts in none", () => {
    const out = plan.rows.filter((r) => r.total < 0);
    expect(out.reduce((sum, r) => sum + rowShare(r, plan.rows)!, 0)).toBeCloseTo(100, 6);
    expect(rowShare(row("coupon"), plan.rows)).toBeCloseTo(100, 6);
    const off = plan.rows.map((r) => (r.id === "rent" ? { ...r, enabled: false } : r));
    expect(rowShare(row("food"), off)!).toBeGreaterThan(rowShare(row("food"), plan.rows)!);
  });

  it("a goal says what it wants, what was put in (spent money too) and what is left; one of every month has nothing «left»", () => {
    expect(facts("trip")).toMatchObject({ [i18n.t("planner.factGoalTarget")]: "1200.00", [i18n.t("planner.factGoalSaved")]: "300.00", [i18n.t("planner.factGoalLeft")]: "900.00" });
    expect(facts("each")).not.toHaveProperty([i18n.t("planner.factGoalLeft")]);
  });

  it("the monthly average only over two months or more", () => {
    const average = i18n.t("planner.factAverage");
    expect(facts("rent")[average]).toBe(formatCurrency(Math.abs(row("rent").total) / plan.monthsCovered));
    expect(facts("rent", 1)).not.toHaveProperty([average]);
  });

  it("is listed under its own section", () => {
    expect(["rent", "trip", "food", "coupon"].map((id) => rowGroup(row(id), i18n.t))).toEqual([i18n.t("planner.groupBills"), i18n.t("planner.groupGoals"), i18n.t("planner.groupMine"), undefined]);
  });
});
