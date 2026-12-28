import { describe, expect, it } from "vitest";
import { buildPlan, billOccurrences, type BudgetLine } from "./plannerUtils";
import { monthFlows, planMonth } from "./planMonthView";
import { billOverdue, computeBillStatus, overdueBills } from "../bills/billsUtils";
import { paydayOutlook } from "../overview/overviewTabs";
import type { Bill, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";

// [planner:late-bills]: a bill never paid is still owed when the month turns, so the plan keeps it until it is paid. What is
// owed is worked out here from the bill's own days, and is the figure the Bills page calls late.

const round2 = (n: number) => Math.round(n * 100) / 100;
const OPENING = 2000;
const born = new Date(2026, 9, 1);
const bill = (over: Partial<BillWithStatus> = {}): BillWithStatus =>
  ({ id: "net", userId: "u", name: "Ίντερνετ", amount: 60, categoryId: "home", frequency: "monthly", isActive: true, dueDay: 20, createdAt: born, anchorDate: born, updatedAt: born, currentPeriodKey: "", isPaidThisPeriod: false, payments: [], monthlyEquivalent: 60, ...over }) as BillWithStatus;
const paid = (...periods: string[]) => periods.map((periodKey) => ({ id: periodKey, userId: "u", billId: "net", periodKey, amount: 60, paidDate: born }) as unknown as BillPayment);
const planOn = (now: Date, bills: BillWithStatus[], lines: BudgetLine[] = [], skip: string[] = []) => buildPlan({ bills, goals: [], incomes: [], lines, now, horizon: 1, openingBalance: OPENING, skipIds: new Set(skip), actuals: { transactions: [], debts: [], overrides: {} } });
const day = (month: number, date: number) => new Date(2026, month - 1, date, 10);
/** What is left at the end of December. */
const endOfYear = (now: Date, bills: BillWithStatus[], lines: BudgetLine[] = []) => {
  const plan = planOn(now, bills, lines);
  return round2(plan.daily.balance[Math.round((new Date(2026, 11, 31).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)]);
};

describe("a bill left unpaid stays in the plan", () => {
  it("the month turning takes nothing off it", () => {
    const late = bill({ payments: paid("2026-10") });
    // November's 60 and December's.
    for (const now of [day(11, 10), day(11, 20), day(11, 30), day(12, 1), day(12, 19), day(12, 21), day(12, 31)]) expect(endOfYear(now, [late])).toBe(OPENING - 120);
  });

  it("two months behind, both wait on today, and each leaves as it is paid", () => {
    const now = day(12, 5);
    const waiting = (payments: BillPayment[]) => planOn(now, [bill({ payments })]).events.filter((e) => e.overdue).map((e) => [e.amount, e.date.getDate(), e.deadline?.getMonth()]);
    expect(waiting([])).toEqual([[-60, 5, 9], [-60, 5, 10]]);
    expect(planOn(now, [bill()]).events.filter((e) => e.late).map((e) => e.expected)).toEqual([new Date(2026, 9, 20), new Date(2026, 10, 20)]);
    expect(waiting(paid("2026-10"))).toEqual([[-60, 5, 10]]);
    expect(waiting(paid("2026-10", "2026-11"))).toEqual([]);
    expect(planOn(now, [bill()]).rows[0]).toMatchObject({ occurrences: 4, total: -240 }); // October, November, December, January
  });

  it("inside its days of grace it is owed too, though not late yet", () => {
    const slow = bill({ dueDay: 28, graceDays: 10, payments: paid("2026-10") } as Partial<BillWithStatus>);
    expect(billOverdue(slow, day(12, 3)).count).toBe(0);
    expect(planOn(day(12, 3), [slow]).events[0]).toMatchObject({ overdue: true, amount: -60, date: new Date(2026, 11, 3) });
    expect(planOn(day(12, 3), [slow]).events[0].late).toBeUndefined();
    expect(endOfYear(day(12, 3), [slow])).toBe(OPENING - 120);
  });

  it("the parts of a year paid in three: the late ones once each, the others on their days", () => {
    const gym = bill({ id: "gym", amount: 300, frequency: "yearly", installmentCount: 3, dueDay: 20, dueMonth: 9, monthlyEquivalent: 25 } as Partial<BillWithStatus>);
    const dates = (now: Date) => billOccurrences(gym, now, new Date(2027, 0, 31)).map((o) => [o.date.getMonth() + 1, o.amount]);
    expect(dates(day(10, 1))).toEqual([[10, 100], [11, 100], [12, 100]]);
    expect(dates(day(12, 1))).toEqual([[10, 100], [11, 100], [12, 100]]);
    expect(dates(new Date(2027, 0, 5))).toEqual([[10, 100], [11, 100], [12, 100]]);
  });

  it("nothing for a month it was paused, switched off or not there yet", () => {
    expect(billOccurrences(bill({ createdAt: day(12, 1), anchorDate: day(12, 1) }), day(12, 5), day(12, 31))).toHaveLength(1);
    expect(planOn(day(12, 5), [bill({ isActive: false })]).events).toEqual([]);
    expect(planOn(day(12, 5), [bill()], [], ["net"]).rows[0].total).toBe(0);
  });

  it("every day of two years, what waits on today is what the Bills page says is late, and no day of the plan is twice", () => {
    const bills = [bill({ payments: paid("2026-11") }), bill({ id: "week", amount: 7.35, frequency: "weekly", dueDay: 3 }), bill({ id: "two", amount: 41.2, intervalCount: 2, dueDay: 31 })];
    for (let i = 0; i < 700; i += 9) {
      const now = new Date(2026, 9, 2 + i);
      const late = planOn(now, bills).events.filter((e) => e.deadline && e.deadline < new Date(now.getFullYear(), now.getMonth(), now.getDate()));
      expect(round2(late.reduce((sum, e) => sum - e.amount, 0))).toBe(overdueBills(bills, now).total);
      for (const one of bills) {
        const days = billOccurrences(one, now, new Date(2028, 11, 31)).map((o) => o.date.getTime());
        expect(new Set(days).size).toBe(days.length);
      }
    }
  });

  it("inside a limit it comes out of the month it is paid in, still not on top of it", () => {
    const home: BudgetLine = { id: "home", label: "Σπίτι", amount: 200, kind: "expense", categoryIds: ["home"] };
    // On 1 December: November's 60, December's 60 and the 80 beside them.
    expect(endOfYear(day(12, 1), [bill({ payments: paid("2026-10") })], [home])).toBe(OPENING - 200);
  });
});

describe("nothing is lost or counted twice as the days go by", () => {
  type Paid = [period: string, amount: number, part?: number];
  const on = (now: Date, over: Partial<Bill>, paidUp: Paid[] = []) =>
    computeBillStatus(bill(over), paidUp.map(([periodKey, amount, installmentIndex]) => ({ id: `${periodKey}-${installmentIndex ?? 0}`, userId: "u", billId: "net", periodKey, amount, installmentIndex, paidDate: born }) as unknown as BillPayment), now);
  const newYear = new Date(2026, 11, 31);
  // What each asks for from 1 October to its last day, counted on the calendar; then what one payment leaves.
  const kinds: [what: string, over: Partial<Bill>, to: Date, asks: number, pay: Paid, leaves: number][] = [
    ["every Wednesday, 7 October to 30 December: 13 × 7.35", { frequency: "weekly", amount: 7.35, dueDay: 3, createdAt: day(10, 5), anchorDate: day(10, 5) }, newYear, 95.55, ["2026-W42", 7.35], 88.2],
    ["every two months on the 31st: October and December", { intervalCount: 2, amount: 41.2, dueDay: 31 }, newYear, 82.4, ["2026-12", 41.2], 41.2],
    ["a year in three, the last part in January: 33.33 + 33.33 + 33.34", { frequency: "yearly", amount: 100, installmentCount: 3, dueMonth: 10 }, new Date(2027, 0, 31), 100, ["2026", 33.33, 1], 66.67],
    ["a year in three, 50 given for the first: 50 left in two", { frequency: "yearly", amount: 100, installmentCount: 3, dueMonth: 9 }, newYear, 100, ["2026", 50, 0], 50],
    ["ten days of grace over the month's end: three times", { dueDay: 28, graceDays: 10 }, newYear, 180, ["2026-11", 60], 120],
    ["paused in November: October and December", { pause: { from: "2026-11", to: "2026-11" } }, newYear, 120, ["2026-12", 60], 60],
    ["starting in November: November and December", { startsOn: "2026-11" }, newYear, 120, ["2026-11", 60], 60],
    ["a changing amount, October paid at 80.10: the other two at that", { isVariableAmount: true }, newYear, 180, ["2026-10", 80.1], 160.2],
  ];

  it.each(kinds)("%s", (_, over, to, asks, pay, leaves) => {
    const sum = (now: Date, paidUp?: Paid[]) => round2(billOccurrences(on(now, over, paidUp), now, to).reduce((total, o) => total + o.amount, 0));
    for (let now = new Date(over.createdAt ?? born); now <= to; now = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)) {
      expect([now.toDateString(), sum(now)]).toEqual([now.toDateString(), asks]);
      expect([now.toDateString(), sum(now, [pay])]).toEqual([now.toDateString(), leaves]);
    }
  });

  it("every week, to the end of the longest view", () => {
    const now = day(12, 28); // a Monday, like all it asks for
    const plan = buildPlan({ bills: [on(now, { frequency: "weekly", amount: 10, dueDay: 1, createdAt: now, anchorDate: now })], goals: [], incomes: [], now, horizon: 36, openingBalance: 0 });
    let mondays = 0;
    for (let d = new Date(2026, 11, 28); d <= plan.end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) mondays++;
    expect(mondays).toBeGreaterThan(120);
    expect(plan.rows[0]).toMatchObject({ occurrences: mondays, total: -10 * mondays });
  });

  it("a year whose first part covered all of it asks for no late 0 €", () => {
    const year = on(day(12, 5), { frequency: "yearly", amount: 300, installmentCount: 3, dueMonth: 9 }, [["2026", 300, 0]]);
    const plan = planOn(day(12, 5), [year]);
    expect(plan.events).toEqual([]);
    expect(plan.rows[0]).toMatchObject({ occurrences: 0, total: 0, note: "paid" });
  });
});

describe("the same late money on every screen", () => {
  it("in a limit and out of one, the month's list, «ως την πληρωμή» and the chart end on one figure", () => {
    // On the 27th: Internet (in the limit) owes November and December, 120; Water (outside it) December's 45.50.
    const bills = [bill({ payments: paid("2026-10") }), bill({ id: "water", name: "Νερό", amount: 45.5, categoryId: "water", dueDay: 5, createdAt: day(12, 1), anchorDate: day(12, 1) })];
    // Of the 80 beside its bills, the share of 5 days in 31 is kept: 12.90.
    const home: BudgetLine = { id: "home", label: "Σπίτι", amount: 200, kind: "expense", categoryIds: ["home"] };
    const now = day(12, 27);
    const plan = planOn(now, bills, [home]);
    const left = round2(OPENING - 120 - 45.5 - 12.9);
    expect(plan.rows.map((row) => row.kept).filter((kept) => kept !== undefined)).toEqual([12.9]);
    expect(endOfYear(now, bills, [home])).toBe(left);
    expect(overdueBills(bills, now).total).toBe(165.5);

    const outlook = paydayOutlook(plan, now);
    expect(outlook).toMatchObject({ bills: 165.5, lines: 12.9, left });
    const month = planMonth(plan, now)!;
    expect(month.slice.close).toBe(left);
    expect(month.rows.map((row) => [row.id, row.total])).toEqual([["net", -120], ["water", -45.5], ["home", -12.9]]);
    expect(monthFlows(month).out.map((item) => [item.label, item.amount])).toEqual([["Ίντερνετ", 60], ["Ίντερνετ", 60], ["Νερό", 45.5], ["Σπίτι", 12.9]]);
  });
});
