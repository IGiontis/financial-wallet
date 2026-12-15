import { describe, it, expect } from "vitest";
import { buildPlan, type BudgetLine } from "./plannerUtils";
import { currentBalance } from "../../shared/utils/balance";
import { budgetMonth } from "../budgets/budgetMonth";
import { billsStillInside } from "./lineSpending";
import { planMonths } from "./payCycles";
import type { BillWithStatus, Transaction } from "../../shared/types/IndexTypes";

// R59 (owner, 2026-12-14): «όριο 300 € για ρούχα· ξοδεύω λιγότερα → το γράφημα να
// ανεβαίνει, περισσότερα → να κατεβαίνει» and «το ~€/μέρα να ανεβαίνει την επόμενη
// μέρα αν δεν ξόδεψα, να κατεβαίνει αν ξόδεψα πιο πολλά — ποτέ αρνητικό».
//
// Each figure is checked against a sum done here from the records alone, with
// nothing borrowed from the plan.

const round2 = (n: number) => Math.round(n * 100) / 100;
const LIMIT = 300;
const OPENING = 2000;
const clothes: BudgetLine = { id: "clothes", label: "Ρούχα", amount: LIMIT, kind: "expense", categoryIds: ["clothes"] };

/** November 2026: thirty days. */
const nov = (day: number) => new Date(2026, 10, day, 10);
const spend = (amount: number, date: Date): Transaction =>
  ({ id: `${date.getTime()}-${amount}`, userId: "u", amount, type: "expense", categoryId: "clothes", date, description: "x", createdAt: date, updatedAt: date }) as Transaction;

/** The plan as the page builds it on `now`: from the money there is then, with the records up to then. */
function planOn(now: Date, records: Transaction[], horizon = 2) {
  const known = records.filter((tx) => (tx.date as Date) <= now);
  const openingBalance = currentBalance(known, { amount: OPENING, date: new Date(2026, 9, 31) });
  return { openingBalance, plan: buildPlan({ bills: [], goals: [], incomes: [], lines: [clothes], now, horizon, openingBalance, skipIds: new Set<string>(), actuals: { transactions: known, debts: [], overrides: {} } }) };
}

/** What the chart says is left at the end of a day. */
const chartAt = ({ plan }: ReturnType<typeof planOn>, day: Date) => {
  const offset = Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() - new Date(plan.start.getFullYear(), plan.start.getMonth(), plan.start.getDate()).getTime()) / 86_400_000);
  return round2(plan.daily.balance[offset]);
};

const END_NOV = new Date(2026, 10, 30);
const END_DEC = new Date(2026, 11, 31);

describe("the planner's chart follows what is really spent on a limit", () => {
  it("inside the limit the month's end stays put: the spending was already set aside", () => {
    const before = planOn(nov(10), []);
    const after = planOn(nov(10), [spend(120, nov(10))]);
    expect(after.openingBalance).toBe(before.openingBalance - 120);
    for (const at of [before, after]) {
      expect(chartAt(at, END_NOV)).toBe(OPENING - LIMIT);
      expect(chartAt(at, END_DEC)).toBe(OPENING - 2 * LIMIT);
    }
  });

  it("past the limit it goes down at once, by what went over", () => {
    const at = planOn(nov(10), [spend(200, nov(5)), spend(180, nov(10))]);
    // 380 of 300: 80 over.
    expect(chartAt(at, END_NOV)).toBe(OPENING - 380);
    expect(chartAt(at, END_DEC)).toBe(OPENING - 380 - LIMIT);
  });

  it("under the limit it goes up when the month turns, by what was not spent", () => {
    const records = [spend(120, nov(10))];
    const lastDay = planOn(nov(30), records);
    const nextDay = planOn(new Date(2026, 11, 1, 10), records);
    expect(chartAt(lastDay, END_DEC)).toBe(OPENING - 2 * LIMIT);
    expect(chartAt(nextDay, END_DEC)).toBe(OPENING - 120 - LIMIT);
    expect(round2(chartAt(nextDay, END_DEC) - chartAt(lastDay, END_DEC))).toBe(LIMIT - 120);
  });

  it("every day of a month agrees with the records: money left = opening − the more of spent and limit", () => {
    const records = [spend(35.4, nov(2)), spend(60.15, nov(9)), spend(110, nov(14)), spend(71.2, nov(20)), spend(49.99, nov(26))];
    for (let day = 1; day <= 30; day++) {
      const spent = records.filter((tx) => (tx.date as Date).getDate() <= day).reduce((sum, tx) => sum + tx.amount, 0);
      expect(chartAt(planOn(nov(day), records), END_NOV)).toBe(round2(OPENING - Math.max(spent, LIMIT)));
    }
  });
});

describe("«~€/μέρα» of a limit, day after day", () => {
  const perDay = (day: number, records: Transaction[]) => budgetMonth([clothes], records.filter((tx) => (tx.date as Date) <= nov(day)), new Date(2026, 10, 1), nov(day)).rows[0].perDay;

  it("goes up the next day when nothing was spent", () => {
    expect(perDay(1, [])).toBe(10); // 300 ÷ 30
    expect(perDay(2, [])).toBe(round2(300 / 29));
    for (let day = 2; day <= 30; day++) expect(perDay(day, [])!).toBeGreaterThan(perDay(day - 1, [])!);
  });

  it("goes down the next day when more than the day's share was spent, stays when exactly it, and up when less", () => {
    expect(perDay(2, [spend(39, nov(1))])).toBe(9); // 261 ÷ 29
    expect(perDay(2, [spend(10, nov(1))])).toBe(10); // 290 ÷ 29
    expect(perDay(2, [spend(5, nov(1))])!).toBeGreaterThan(10);
  });

  it("is never negative: at the limit or past it there is none to show", () => {
    expect(perDay(15, [spend(300, nov(15))])).toBeUndefined();
    expect(perDay(15, [spend(340, nov(15))])).toBeUndefined();
    for (let day = 1; day <= 30; day++) for (const amount of [0, 0.01, 150, 299.99, 300, 1000]) expect(perDay(day, amount ? [spend(amount, nov(1))] : []) ?? 0).toBeGreaterThanOrEqual(0);
  });
});

// The owner's «Α» (R59, 2026-12-14): a bill in a limit's category is paid out of the limit,
// before it is paid as after. Until then a limit of 200 with a 60 € bill in it cost 260 a month.
describe("a bill inside a limit's categories is paid out of the limit", () => {
  const home: BudgetLine = { id: "home", label: "Σπίτι", amount: 200, kind: "expense", categoryIds: ["home"] };
  const NOW = nov(10);
  const bill = (over: Partial<BillWithStatus> = {}): BillWithStatus =>
    ({ id: "net", userId: "u", name: "Ίντερνετ", amount: 60, categoryId: "home", frequency: "monthly", isActive: true, dueDay: 20, createdAt: new Date(2026, 0, 1), anchorDate: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), currentPeriodKey: "2026-11", isPaidThisPeriod: false, payments: [], monthlyEquivalent: 60, ...over }) as BillWithStatus;
  const at = (date: Date, amount: number, categoryId = "home"): Transaction => ({ ...spend(amount, date), id: `${categoryId}${date.getTime()}${amount}`, categoryId });

  const planWith = (bills: BillWithStatus[], transactions: Transaction[] = [], over: { horizon?: number; line?: BudgetLine; skip?: string[]; opening?: number } = {}) =>
    buildPlan({ bills, goals: [], incomes: [], lines: [over.line ?? home], now: NOW, horizon: over.horizon ?? 3, openingBalance: over.opening ?? OPENING, skipIds: new Set(over.skip ?? []), actuals: { transactions, debts: [], overrides: {} } });
  /** The balance at the end of a day, off the daily walk. */
  const endOf = (plan: ReturnType<typeof planWith>, y: number, m: number, d: number) => chartAt({ openingBalance: 0, plan }, new Date(y, m, d));

  it("takes 200 a month in all, not 260 — this month and the next ones", () => {
    const plan = planWith([bill()]);
    expect(plan.rows.map((r) => [r.id, r.total])).toEqual([["net", -240], ["home", -560]]); // November to February: 4 × 60, and 4 × (200 − 60)
    expect(endOf(plan, 2026, 10, 30)).toBe(OPENING - 200);
    expect(endOf(plan, 2026, 11, 31)).toBe(OPENING - 400);
    expect(endOf(plan, 2027, 0, 31)).toBe(OPENING - 600);
  });

  it("the day the bill is paid changes nothing further on: the chart no longer jumps up", () => {
    const before = planWith([bill()]);
    const paid = bill({ isPaidThisPeriod: true, payments: [{ id: "p", billId: "net", periodKey: "2026-11", amount: 60, paidDate: NOW }] as unknown as BillWithStatus["payments"] });
    const after = planWith([paid], [at(NOW, 60)], { opening: OPENING - 60 });
    for (const [y, m, d] of [[2026, 10, 30], [2026, 11, 31], [2027, 0, 31]]) expect(endOf(after, y, m, d)).toBe(endOf(before, y, m, d));
  });

  it("each month costs the more of the limit and of what is spent and billed in it", () => {
    // Worked out from the records and the bills alone.
    for (const limit of [0, 50, 60, 200, 333.33])
      for (const billed of [0.01, 60, 199.99, 240])
        for (const spent of [0, 30, 150, 260]) {
          const plan = planWith([bill({ amount: billed })], spent ? [at(nov(5), spent)] : [], { line: { ...home, amount: limit } });
          const november = Math.max(limit - spent, billed); // what is still to leave: the spent has left already
          const later = Math.max(limit, billed);
          expect(endOf(plan, 2026, 10, 30)).toBeCloseTo(OPENING - november, 2);
          expect(endOf(plan, 2027, 0, 31)).toBeCloseTo(OPENING - november - 2 * later, 2);
          // The rows say the same as the line: in, out and what is left.
          const rows = plan.rows.reduce((sum, row) => sum + row.total, 0);
          expect(Math.abs(OPENING + rows - plan.endingBalance)).toBeLessThan(0.02);
        }
  });

  it("leaves a bill of another category, and one switched off, out of the limit", () => {
    expect(endOf(planWith([bill({ categoryId: "phone" })]), 2026, 11, 31)).toBe(OPENING - 2 * 260);
    expect(endOf(planWith([bill()], [], { skip: ["net"] }), 2026, 11, 31)).toBe(OPENING - 2 * 200);
    // The limit off: the bill alone.
    expect(endOf(planWith([bill()], [], { skip: ["home"] }), 2026, 11, 31)).toBe(OPENING - 2 * 60);
  });

  it("takes it only in the months it falls in: a bill every three months", () => {
    const water = bill({ id: "water", amount: 90, frequency: "monthly", intervalCount: 3, dueDay: 15, anchorDate: new Date(2026, 11, 1), createdAt: new Date(2026, 11, 1) });
    const plan = planWith([water], [], { horizon: 5 });
    const perMonth = planMonths(plan).slice(0, 5).map((m) => round2(m.lines));
    const billed = planMonths(plan).slice(0, 5).map((m) => round2(m.bills));
    perMonth.forEach((lines, i) => expect(round2(lines + billed[i])).toBe(200));
    expect(billed.filter((b) => b > 0).length).toBeGreaterThan(0);
  });

  it("a day's balance does not depend on how far ahead the plan looks", () => {
    const long = planWith([bill({ dueDay: 28 })], [at(nov(3), 41.7)], { horizon: 12 });
    for (const horizon of [1, 2, 3, 6]) {
      const short = planWith([bill({ dueDay: 28 })], [at(nov(3), 41.7)], { horizon });
      for (let day = 0; day <= short.days; day++) expect(short.daily.balance[day]).toBeCloseTo(long.daily.balance[day], 6);
    }
  });

  it("a season takes its bills in its own months only", () => {
    const winter: BudgetLine = { ...home, from: "2026-12", to: "2027-01" };
    const plan = planWith([bill()], [], { line: winter });
    expect(endOf(plan, 2026, 10, 30)).toBe(OPENING - 60);
    expect(endOf(plan, 2026, 11, 31)).toBe(OPENING - 260);
    expect(endOf(plan, 2027, 0, 31)).toBe(OPENING - 460);
  });

  it("says what of the limit waits for its bills, month by month", () => {
    const bills = [bill(), bill({ id: "tv", amount: 12.5 }), bill({ id: "phone", categoryId: "phone", amount: 30 })];
    const plan = planWith(bills);
    expect(billsStillInside(home, plan.events, bills, NOW)).toBe(72.5);
    expect(billsStillInside(home, plan.events, bills, new Date(2026, 11, 1))).toBe(72.5);
    expect(billsStillInside({ categoryIds: ["food"] }, plan.events, bills, NOW)).toBe(0);
    // With the limit's own row they make the month's 200.
    expect(round2(planMonths(plan)[1].lines + 72.5)).toBe(200);
  });
});
