import { describe, expect, it } from "vitest";
import type { DebtWithStatus } from "../../shared/types/IndexTypes";
import { computeDebtStatus } from "../debts/debtsUtils";
import { incomeOccurrenceKey } from "../incomes/incomesUtils";
import { monthlyIncome } from "../../test/incomes";
import { movedInto, occurrenceKey, type Actuals, type OccurrenceOverride } from "./plannerActuals";
import { withOverride } from "./plannerInputs";
import { buildPlan, type OneOff } from "./plannerUtils";

// One time said to come (or leave) on another day, in and out of the plan's
// window, for all three things that can be moved: an income, an extra income, a
// loan's instalment. Today is 17 December 2026, the window two months: to 28
// February 2027; the look-back reaches 22 November. Every figure is by hand, and
// each row is then checked against its events and against the balance walked.

const NOW = new Date(2026, 11, 17, 10);
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const actuals = (overrides: Record<string, OccurrenceOverride>, debts: DebtWithStatus[] = []): Actuals => ({ transactions: [], debts, overrides });

const base = { bills: [], incomes: [], goals: [], debts: [], lines: [], oneOffs: [], now: NOW, horizon: 2, openingBalance: 5000 };
type Input = Parameters<typeof buildPlan>[0];

/** The dated money of one plan, and its row, its events and its closing balance telling the same sum. */
const moneyOf = (over: Partial<Input>) => {
  const plan = buildPlan({ ...base, ...over } as Input);
  const cents = (n: number) => Math.round(n * 100) / 100;
  const byEvents = cents(plan.events.reduce((sum, e) => sum + e.amount, 0));
  expect(cents(plan.rows.reduce((sum, r) => sum + r.total, 0))).toBe(byEvents);
  expect(cents(plan.points[plan.points.length - 1].balance - 5000)).toBe(byEvents);
  return plan.events.map((e) => `${e.date.getDate()}/${e.date.getMonth() + 1} ${e.amount}`);
};

describe("an extra income moved, this time only", () => {
  const coupon: OneOff = { id: "coupon", label: "Coupon", amount: 90, date: "2026-10-05", every: 1 };
  const said = (due: Date, date: string, over: OccurrenceOverride = {}) => ({ [occurrenceKey("oneoff", "coupon", due)]: { date, ...over } });
  // Its own days in the window: 5 January and 5 February (5 December has gone and nothing was ever recorded: taken as come).
  const usual = ["5/1 90", "5/2 90"];

  it("not moved: its own days", () => expect(moneyOf({ oneOffs: [coupon], actuals: actuals({}) })).toEqual(usual));

  it("from before the look-back into the window is counted on the day said", () =>
    expect(moneyOf({ oneOffs: [coupon], actuals: actuals(said(day(2026, 11, 5), "2027-01-20")) })).toEqual(["5/1 90", "20/1 90", "5/2 90"]));

  it("from after the end into the window is counted on the day said", () =>
    expect(moneyOf({ oneOffs: [coupon], actuals: actuals(said(day(2027, 3, 5), "2027-02-27")) })).toEqual([...usual, "27/2 90"]));

  it("from the window past its end is in neither the row nor the balance", () =>
    expect(moneyOf({ oneOffs: [coupon], actuals: actuals(said(day(2027, 2, 5), "2027-03-10")) })).toEqual(["5/1 90"]));

  it("a single one, moved from a month ago, is the row's only money", () =>
    expect(moneyOf({ oneOffs: [{ ...coupon, date: "2026-11-05", every: undefined }], actuals: actuals(said(day(2026, 11, 5), "2027-01-20")) })).toEqual(["20/1 90"]));

  it("a day the entry no longer has is nobody's money", () =>
    expect(moneyOf({ oneOffs: [coupon], actuals: actuals(said(day(2026, 11, 9), "2027-01-20")) })).toEqual(usual));

  it("one that came, or is not coming, is not brought in by its date", () => {
    expect(moneyOf({ oneOffs: [coupon], actuals: actuals(said(day(2026, 11, 5), "2027-01-20", { state: "received" })) })).toEqual(usual);
    expect(moneyOf({ oneOffs: [coupon], actuals: actuals(said(day(2026, 11, 5), "2027-01-20", { state: "skipped" })) })).toEqual(usual);
  });
});

describe("an income moved, through the whole plan", () => {
  const rent = monthlyIncome("rent", "Rent", 400, 5);
  const said = (due: string, date: string, over: OccurrenceOverride = {}) => actuals({ [incomeOccurrenceKey("rent", "2026-12-05")]: { state: "skipped" }, [incomeOccurrenceKey("rent", due)]: { date, ...over } });

  it("is counted once wherever it comes from, at the amount said for it", () => {
    expect(moneyOf({ incomes: [rent], actuals: said("2026-11-05", "2027-01-20", { amount: 350 }) })).toEqual(["5/1 400", "20/1 350", "5/2 400"]);
    expect(moneyOf({ incomes: [rent], actuals: said("2027-04-05", "2027-02-20") })).toEqual(["5/1 400", "5/2 400", "20/2 400"]);
    expect(moneyOf({ incomes: [rent], actuals: said("2027-02-05", "2027-03-20") })).toEqual(["5/1 400"]);
  });

  it("a moved day that has just passed is held on today, late", () => {
    const plan = buildPlan({ ...base, incomes: [rent], actuals: said("2026-11-05", "2026-12-10") } as Input);
    expect(plan.events.find((e) => e.late)).toMatchObject({ date: day(2026, 12, 17), amount: 400, expected: day(2026, 11, 5) });
  });
});

describe("a loan's instalment moved", () => {
  // 10.000 at 7 % over 60 months: 198,01 a month, on the 14th.
  const loan = (over: Partial<DebtWithStatus> = {}) =>
    ({
      id: "loan", userId: "u1", person: "Bank", direction: "owed_by_me", amount: 10000, remaining: 9000, interestRate: 7, termMonths: 60, date: day(2026, 4, 14),
      isSettled: false, payments: [{ id: "p", amount: 198.01, date: day(2026, 12, 14) }], paid: 198.01, createdAt: day(2026, 4, 14), updatedAt: day(2026, 4, 14), ...over,
    }) as unknown as DebtWithStatus;
  const said = (due: Date, date: string) => ({ [occurrenceKey("loan", "loan", due)]: { date } });
  const plan = (debt: DebtWithStatus, overrides: Record<string, OccurrenceOverride> = {}) => moneyOf({ debts: [debt], actuals: actuals(overrides, [debt]) });
  const usual = ["14/1 -198.01", "14/2 -198.01"];

  it("into the window from either side, and out of it", () => {
    expect(plan(loan())).toEqual(usual);
    expect(plan(loan(), said(day(2026, 11, 14), "2027-01-20"))).toEqual(["14/1 -198.01", "20/1 -198.01", "14/2 -198.01"]);
    expect(plan(loan(), said(day(2027, 4, 14), "2027-02-20"))).toEqual([...usual, "20/2 -198.01"]);
    expect(plan(loan(), said(day(2027, 2, 14), "2027-03-20"))).toEqual(["14/1 -198.01"]);
  });

  it("never asks for more than the balance: the last, smaller payment brought forward is that payment", () => {
    // 600 over 4 months from 14 November: December's 152,19 paid, and 100 more: two whole instalments and a smaller one in March.
    const left = loan({ amount: 600, termMonths: 4, date: day(2026, 11, 14), payments: [{ id: "extra", amount: 100, date: day(2026, 12, 1) }, { id: "p", amount: 152.19, date: day(2026, 12, 14) }] as DebtWithStatus["payments"], paid: 252.19 });
    const all = moneyOf({ debts: [left], horizon: 6, actuals: actuals({}, [left]) });
    const sums = all.map((line) => -Number(line.split(" ")[1]));
    expect(sums).toHaveLength(3);
    expect(sums[0]).toBe(sums[1]);
    expect(sums[2]).toBeLessThan(sums[1]);
    // 600 − 252,19 = 347,81 of debt, and a few euros of interest at 7 % over it.
    const total = sums.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(347.81);
    expect(total).toBeLessThan(358);
    const forward = plan(left, said(day(2027, 3, 14), "2027-02-20"));
    expect(forward).toEqual([all[0], all[1], all[2].replace("14/3", "20/2")]);
    // Moved past the end, the February one is not replaced by one that is not owed.
    expect(plan(left, said(day(2027, 2, 14), "2027-03-20"))).toEqual([all[0]]);
  });
});

it("reads only the keys it is asked for, and only days it can read", () => {
  const overrides = {
    "oneoff:a:2026-11-05": { date: "2027-01-20" },
    "oneoff:a:2027-01-05": { date: "2027-01-20" },
    "oneoff:ab:2026-11-05": { date: "2027-01-20" },
    "oneoff:a:broken": { date: "2027-01-20" },
    "oneoff:a:2026-10-05": { date: "" },
  };
  expect(movedInto(overrides, "oneoff", "a", day(2026, 12, 17), day(2027, 2, 28))).toEqual([day(2026, 11, 5)]);
});

/** The dated money alone, the late ones said so. */
const dated = (over: Partial<Input>) => buildPlan({ ...base, ...over } as Input).events.map((e) => `${e.date.getDate()}/${e.date.getMonth() + 1} ${e.amount}${e.late ? " late" : ""}`);

describe("a loan's instalment moved, against what is paid and owed", () => {
  // 1.200 without interest over 12 months from 14 June 2026: 100 on every 14th.
  const plan = (paid: [number, Date][], said: [Date, OccurrenceOverride][], horizon = 2) => {
    const debt = computeDebtStatus(
      { id: "loan", userId: "u1", person: "Bank", direction: "owed_by_me", amount: 1200, interestRate: 0, termMonths: 12, date: day(2026, 6, 14), createdAt: NOW, updatedAt: NOW } as never,
      paid.map(([amount, date], i) => ({ id: `p${i}`, userId: "u1", debtId: "loan", amount, date, createdAt: date })) as never,
      NOW,
    ) as DebtWithStatus;
    return dated({ horizon, debts: [debt], actuals: { transactions: [], debts: [debt], overrides: Object.fromEntries(said.map(([due, o]) => [occurrenceKey("loan", "loan", due), o])) } });
  };
  // 350 left: four payments, 100 + 100 + 100 + 50, January to April.
  const left350: [number, Date][] = [[750, day(2026, 11, 1)], [100, day(2026, 12, 14)]];

  it("paid on the day it was moved to is not asked for again", () => {
    const paid = [...[7, 8, 9, 10].map((m): [number, Date] => [100, day(2026, m, 14)]), [100, day(2026, 12, 10)] as [number, Date], [100, day(2026, 12, 14)] as [number, Date]];
    expect(plan(paid, [[day(2026, 11, 14), { date: "2026-12-10" }]])).toEqual(["14/1 -100", "14/2 -100"]);
  });
  it("one skipped past the end does not use up a place in the balance", () => {
    // 400 left: January, February, (March skipped), April brought to 20 February.
    const paid: [number, Date][] = [[700, day(2026, 11, 1)], [100, day(2026, 12, 14)]];
    const said: [Date, OccurrenceOverride][] = [[day(2027, 3, 14), { state: "skipped" }], [day(2027, 5, 14), { date: "2027-02-20" }]];
    // Owed: Jan, Feb, Apr, May = 4. The same 28 February whatever the window.
    const upToFeb = (h: number) => plan(paid, said, h).filter((l) => /\/[12] /.test(l));
    expect(upToFeb(2)).toEqual(["14/1 -100", "14/2 -100", "20/2 -100"]);
    expect(upToFeb(3)).toEqual(upToFeb(2));
  });
  it("the smaller last one brought forward past March is still the smaller one; one after it is not owed", () => {
    expect(plan(left350, [[day(2027, 4, 14), { date: "2027-02-20" }]])).toEqual(["14/1 -100", "14/2 -100", "20/2 -50"]);
    expect(plan(left350, [[day(2027, 5, 14), { date: "2027-02-20" }]])).toEqual(["14/1 -100", "14/2 -100"]);
  });
  it("one from three months back is found", () => expect(plan(left350, [[day(2026, 9, 14), { date: "2027-01-20" }]])).toEqual(["14/1 -100", "20/1 -100", "14/2 -100"]));
});

it("a one-off moved to the window's very first or very last day is in it", () => {
  const one: OneOff = { id: "c", label: "C", amount: 90, date: "2026-11-05" };
  const on = (date: string) => dated({ oneOffs: [one], actuals: { transactions: [], debts: [], overrides: { "oneoff:c:2026-11-05": { date } } } });
  expect(on("2026-11-22")).toEqual(["17/12 90 late"]);
  expect(on("2026-11-21")).toEqual([]);
  expect(on("2027-02-28")).toEqual(["28/2 90"]);
  expect(on("2027-03-01")).toEqual([]);
});

it("a time moved to a day still ahead is not forgotten when something else is said, however old its own day", () => {
  const said = { "income:rent:2026-11-05": { date: "2027-04-20" } };
  expect(withOverride(said, "income:rent:2027-04-05", { amount: 400 }, new Date(2027, 2, 10))).toHaveProperty(["income:rent:2026-11-05"]);
});
