import { beforeAll, describe, expect, it } from "vitest";
import { addDays, endOfMonth, getDay } from "date-fns";
import i18n from "../../i18n";
import { incomesVsBills } from "../analytics/incomesVsBills";
import { calendarItems, type CalendarSources } from "../calendar/calendarDays";
import { buildPlan } from "../plannerPage/plannerUtils";
import { toISODay } from "../../shared/utils/dates";
import { monthlyIncome, monthlySalary } from "../../test/incomes";
import type { Transaction } from "../../shared/types/IndexTypes";
import {
  arrivalTransaction,
  cleanIncome,
  incomeInMonth,
  incomeMonthItems,
  incomeMonthsAhead,
  incomeOccurrences,
  incomeStartsLater,
  incomeYear,
  monthSummary,
  resolveIncomes,
  undoableArrivals,
  type Income,
} from "./incomesUtils";
import { draftToIncome, incomeToDraft } from "./incomeForm";
import { makeFormats, scheduleText } from "./incomeText";

// An income that comes the Friday before when its day is on a weekend (R29). November 2026: the 1st is a
// Sunday, so that pay is on Friday 30 October. In 2027 the 1st is on a weekend in May (Sat) and August (Sun).

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const first = (over: Partial<Income> = {}) => monthlySalary(1000, 1, { fridayBefore: true, ...over });
const days = (income: Income, from: Date, to: Date) => incomeOccurrences(income, from, to).map((o) => toISODay(o.date));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the day it is expected", () => {
  it("a Sunday is the Friday before, a Saturday too, a weekday itself", () => {
    expect(days(first(), day(2026, 10, 2), day(2026, 12, 31))).toEqual(["2026-10-30", "2026-12-01"]);
    expect(days(first(), day(2027, 4, 2), day(2027, 6, 1))).toEqual(["2027-04-30", "2027-06-01"]); // 1 May 2027: Saturday
  });

  it("over ten years, checked day by day: never a weekend, never more than two days early, one a month", () => {
    const found = incomeOccurrences(first({ day: 31 }), day(2026, 1, 1), day(2035, 12, 31));
    expect(found).toHaveLength(120);
    for (const [i, o] of found.entries()) {
      const last = endOfMonth(new Date(2026, i, 1));
      const expected = getDay(last) === 6 ? addDays(last, -1) : getDay(last) === 0 ? addDays(last, -2) : last;
      expect(toISODay(o.date)).toBe(toISODay(expected));
      expect(o.due).toBe(toISODay(last));
    }
  });

  it("keeps its own day for its records and its month: Friday 30 October is November's", () => {
    const [pay] = incomeOccurrences(first(), day(2026, 10, 15), day(2026, 11, 15));
    expect(pay).toMatchObject({ due: "2026-11-01", forMonth: "2026-11", key: "income:salary:2026-11-01" });
  });

  it("two windows side by side have each time once, wherever they meet", () => {
    for (let d = 1; d <= 40; d++) {
      const cut = addDays(day(2026, 10, 10), d);
      const both = [...days(first(), day(2026, 9, 2), cut), ...days(first(), addDays(cut, 1), day(2027, 1, 31))];
      expect(both).toEqual(["2026-10-01", "2026-10-30", "2026-12-01", "2027-01-01"]);
    }
  });

  it("an income without the choice, or a weekly one, stays on its day", () => {
    expect(days(monthlySalary(1000, 1), day(2026, 10, 2), day(2026, 11, 30))).toEqual(["2026-11-01"]);
    const saturdays = cleanIncome({ id: "w", name: "W", kind: "work", amount: 50, frequency: "weekly", day: 6, start: "2026-10-01", fridayBefore: true })!;
    expect(saturdays.fridayBefore).toBeUndefined();
    expect(days(saturdays, day(2026, 10, 1), day(2026, 10, 11))).toEqual(["2026-10-03", "2026-10-10"]);
  });

  it("the start, the end and a pause stay with its own month", () => {
    expect(days(first({ start: "2026-11" }), day(2026, 1, 1), day(2026, 12, 31))).toEqual(["2026-10-30", "2026-12-01"]);
    expect(days(first({ end: "2026-10" }), day(2026, 10, 1), day(2026, 12, 31))).toEqual(["2026-10-01"]);
    expect(days(first({ pause: { from: "2026-11", to: "2026-11" } }), day(2026, 10, 1), day(2026, 12, 31))).toEqual(["2026-10-01", "2026-12-01"]);
  });

  it("starting in November it is still to come until 30 October, and running from then", () => {
    const starts = first({ start: "2026-11" });
    expect(incomeStartsLater(starts, day(2026, 10, 20))).toEqual(day(2026, 10, 30));
    expect(incomeStartsLater(starts, day(2026, 10, 31))).toBeUndefined();
  });
});

describe("the figures count it in the month it is for", () => {
  const now = day(2026, 10, 15);

  it("October and November have one each, and the year twelve", () => {
    expect(incomeMonthsAhead([first()], [], now).map((m) => m.total)).toEqual(Array(12).fill(1000));
    expect(incomeYear([first()], [], now).total).toBe(12000);
    expect(incomeMonthItems([first()], [], day(2026, 11, 1)).map((i) => toISODay(i.date))).toEqual(["2026-10-30"]);
  });

  it("a year that starts on a weekend loses nothing in Statistics: 12 × 1.000", () => {
    // 1 January 2028 is a Saturday: the pay is on 31 December 2027, and is January's.
    const at = day(2027, 6, 15);
    const year = (y: number) => incomesVsBills(y, { incomes: [first()], transactions: [], bills: [], now: at });
    expect(year(2028).months[0].income).toBe(1000);
    expect(year(2028).income).toBe(12000);
    expect(year(2027).months[11].income).toBe(1000);
  });

  it("on a month drawn by day it is there from the 1st, and on its own day otherwise", () => {
    expect(incomeInMonth(first(), [], day(2026, 11, 10))).toEqual({ amount: 1000, dayOfMonth: 1 });
    expect(incomeInMonth(first({ day: 15 }), [], day(2026, 11, 10))).toEqual({ amount: 1000, dayOfMonth: 13 }); // Sunday the 15th
    expect(incomeInMonth(first(), [], day(2026, 12, 10))).toEqual({ amount: 1000, dayOfMonth: 1 });
  });
});

describe("«Arrived»", () => {
  const now = day(2026, 10, 30);
  const window = [day(2026, 9, 1), day(2026, 12, 31)] as const;
  const statusOf = (incomes: Income[], transactions: Transaction[], overrides = {}, at = now) => resolveIncomes(incomes, { transactions, overrides, now: at }, ...window).find((s) => s.forMonth === "2026-11")!;
  const record = (income: Income, date: Date) => {
    const status = statusOf([income], []);
    return { ...arrivalTransaction(income, status, { amount: 1000, date, categoryId: "c" }), id: "t", userId: "u", createdAt: date, updatedAt: date } as unknown as Transaction;
  };

  it("is offered as due today on the Friday, and is late from the Saturday", () => {
    expect(statusOf([first()], [])).toMatchObject({ state: "due", daysUntil: 0, canArrive: true });
    expect(statusOf([first()], [], {}, day(2026, 10, 31))).toMatchObject({ state: "late", lateDays: 1 });
  });

  it("on the Friday is on time, for November", () => {
    const came = record(first(), now);
    expect(came.incomeDue).toBe("2026-11-01");
    const statuses = resolveIncomes([first()], { transactions: [came], now }, ...window);
    const status = statuses.find((s) => s.forMonth === "2026-11")!;
    expect(status).toMatchObject({ state: "arrived" });
    expect([status.earlyDays, status.lateDays]).toEqual([undefined, undefined]);
    expect(monthSummary(statuses, "2026-11")).toMatchObject({ arrived: 1000, missing: 0, count: 1 });
    expect(toISODay(undoableArrivals(first(), statuses, [came])[0].due)).toBe("2026-11-01"); // «for Nov 2026»
  });

  it("choosing it later, or taking it back, leaves what is recorded and said where it was", () => {
    const plain = first({ fridayBefore: undefined });
    const came = record(plain, day(2026, 10, 30));
    expect(statusOf([first()], [came]).state).toBe("arrived");
    expect(statusOf([plain], [record(first(), now)]).state).toBe("arrived");
    const said = { "income:salary:2026-11-01": { state: "skipped" as const } };
    expect([statusOf([first()], [], said).state, statusOf([plain], [], said).state]).toEqual(["skipped", "skipped"]);
  });
});

describe("the other screens put it on the Friday", () => {
  it("the Planner: the balance goes up on 30 October, and never twice", () => {
    const now = day(2026, 10, 15);
    const plan = buildPlan({ bills: [], goals: [], incomes: [first({ start: "2026-11" })], openingBalance: 500, horizon: 3, now, actuals: { transactions: [], debts: [], overrides: {} } });
    expect(plan.events.map((e) => toISODay(e.date))).toEqual(["2026-10-30", "2026-12-01", "2027-01-01"]);
    // A second way: what was in hand and three pays.
    expect(plan.points[plan.points.length - 1].balance).toBe(500 + 3 * 1000);
  });

  it("the Planner keeps a word said about one just outside its look-back", () => {
    // Its own day 1 November is 25 days before 26 November, the Friday 27: outside, and still waited for on the 28th.
    const now = day(2026, 11, 26);
    const overrides = { "income:salary:2026-11-01": { date: "2026-11-28" } };
    const plan = buildPlan({ bills: [], goals: [], incomes: [first()], openingBalance: 0, horizon: 1, now, actuals: { transactions: [], debts: [], overrides } });
    expect(plan.events.map((e) => toISODay(e.date))).toEqual(["2026-11-28", "2026-12-01"]);
  });

  it("the Calendar: on 30 October, and nothing on 1 November", () => {
    const now = day(2026, 10, 15);
    const statuses = resolveIncomes([first({ start: "2026-11" })], { transactions: [], now }, day(2026, 10, 1), day(2026, 11, 30));
    const sources = { now, bills: [], statuses, incomeName: () => "Pay", oneOffs: [], debts: [], goalEvents: [], debtEvents: [] } as CalendarSources;
    expect(calendarItems(day(2026, 10, 1), sources).map((i) => [toISODay(i.date), i.amount])).toEqual([["2026-10-30", 1000]]);
    expect(calendarItems(day(2026, 11, 1), sources)).toEqual([]);
  });
});

describe("stored and said", () => {
  it("is kept only as «yes»; one saved before the choice stays without it, unchanged by its own form", () => {
    const old = monthlyIncome("x", "X", 10, 5);
    expect(cleanIncome(old)).toEqual(old);
    expect(draftToIncome(incomeToDraft(old, (n) => n, day(2026, 10, 1)), (n) => n)).toEqual({ ...old });
    const chosen = { ...old, fridayBefore: true };
    expect(draftToIncome(incomeToDraft(chosen, (n) => n, day(2026, 10, 1)), (n) => n)).toEqual(chosen);
    expect(cleanIncome({ ...old, fridayBefore: "yes" })).toEqual(old);
  });

  it("the schedule says it", () => {
    expect(scheduleText(first(), i18n.t, makeFormats("en"))).toBe("every month on the 1 · if on a weekend, the Friday before");
    expect(scheduleText(monthlySalary(1000, 1), i18n.t, makeFormats("en"))).toBe("every month on the 1");
  });
});
