import { describe, expect, it } from "vitest";
import { addDays, addMonths, differenceInCalendarDays, getDaysInMonth, startOfDay, startOfMonth } from "date-fns";
import type { Transaction } from "../../shared/types/IndexTypes";
import { incomeOccurrenceKey, incomeWindow, resolveIncomes, type Income } from "../incomes/incomesUtils";
import { monthlyIncome, monthlySalary, undatedIncome } from "../../test/incomes";
import { planIncomes, type IncomePlan } from "./plannerIncomes";
import type { Actuals, OccurrenceOverride } from "./plannerActuals";

// `planIncomes` on its own: every income's times across the new year, what each
// is worth to the plan, and what is handed on. (`plannerIncomes.test.ts` checks
// the same money through the whole plan.) Each figure is worked out by hand,
// then every row is added up again from its events and its days (`addsUp`).
//
// Today is Thursday 17 December 2026; the look-back reaches 22 November (25 days).

const NOW = new Date(2026, 11, 17, 10);
const TODAY = startOfDay(NOW);
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const cents = (n: number) => Math.round(n * 100) / 100;

const SALARY = monthlySalary(1450.35, 31);
const RENT = monthlyIncome("rent", "Rent", 400, 5);

let n = 0;
const came = (incomeId: string, due: string, amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "income", amount, categoryId: "c", description: "Bank", date, createdAt: date, updatedAt: date, incomeId, incomeDue: due, ...over }) as Transaction;
const actuals = (transactions: Transaction[] = [], overrides: Record<string, OccurrenceOverride> = {}, over: Partial<Actuals> = {}): Actuals => ({ transactions, debts: [], overrides, ...over });

const run = (incomes: Income[], end: Date, over: { actuals?: Actuals; skipIds?: ReadonlySet<string>; now?: Date } = {}) => {
  const now = over.now ?? NOW;
  const today = startOfDay(now);
  return planIncomes(incomes, { today, end, days: differenceInCalendarDays(end, today), skipIds: new Set(), now, ...over });
};
const events = (p: IncomePlan) => p.events.map((e) => [e.date.toDateString(), e.incomeId, e.amount]);
const list = (...rows: [Date, string, number][]) => rows.map(([d, id, amount]) => [d.toDateString(), id, amount]);
const statusOf = (p: IncomePlan, id: string, due: string) => p.occurrences.find((o) => o.key === incomeOccurrenceKey(id, due));

/** Each row a second way: its dated times, and its undated ones walked a day at a time. */
const addsUp = (p: IncomePlan, today = TODAY) => {
  for (const row of p.rows) {
    let total = p.events.filter((e) => e.incomeId === row.id).reduce((s, e) => s + e.amount, 0);
    for (const s of p.spreads.filter((x) => x.incomeId === row.id)) for (let d = s.from; d <= s.to; d++) total += s.amount / getDaysInMonth(addDays(today, d));
    expect(cents(total), row.label).toBe(row.total);
  }
};

describe("with nothing to check against", () => {
  it("takes every time from today to the end at its word, the 31st in February on the 28th", () => {
    const p = run([RENT, SALARY], day(2027, 2, 28));
    expect(events(p)).toEqual(
      list([day(2026, 12, 31), "salary", 1450.35], [day(2027, 1, 31), "salary", 1450.35], [day(2027, 2, 28), "salary", 1450.35], [day(2027, 1, 5), "rent", 400], [day(2027, 2, 5), "rent", 400]),
    );
    // 3 × 1.450,35 = 4.351,05 and 2 × 400 — December's rent of the 5th is behind today.
    expect(p.rows.map((r) => [r.id, r.total, r.occurrences, r.each, r.pay])).toEqual([["salary", 4351.05, 3, 1450.35, true], ["rent", 800, 2, 400, undefined]]);
    expect([p.occurrences, p.spreads, p.claimed.size]).toEqual([[], [], 0]);
    addsUp(p);
  });

  it("counts today and the last day, and nothing a day either side", () => {
    const at = (d: number) => monthlyIncome(`d${d}`, `${d}`, 10, d);
    const p = run([at(16), at(17), at(20), at(21)], day(2026, 12, 20));
    expect(p.events.map((e) => e.incomeId)).toEqual(["d17", "d20"]);
    expect(p.rows.map((r) => r.total)).toEqual([0, 10, 10, 0]);
  });
});

describe("an income with no day", () => {
  it("is worth the days of each month the window holds: 15 of December, 10 of January", () => {
    // 310 a month is 10 a day in both: 15 × 10 + 10 × 10.
    const p = run([undatedIncome("help", "Help", 310)], day(2027, 1, 10));
    expect(p.spreads).toEqual([{ incomeId: "help", from: 0, to: 14, amount: 310 }, { incomeId: "help", from: 15, to: 24, amount: 310 }]);
    expect(p.rows[0]).toMatchObject({ total: 250, occurrences: 2, each: 310 });
    expect(p.events).toEqual([]);
    addsUp(p);
  });

  it("rounds the sum once, not each month on its own", () => {
    // 96 × 15/31 = 46,4516… and 96 × 5/31 = 15,4838… → 61,9354… = 61,94; each rounded first it would be 46,45 + 15,48 = 61,93.
    const p = run([undatedIncome("help", "Help", 96)], day(2027, 1, 5));
    expect(p.rows[0].total).toBe(61.94);
    addsUp(p);
  });

  it("gives a leap February its 29 days: a whole month is the whole figure", () => {
    const now = new Date(2028, 1, 1, 9);
    const p = run([undatedIncome("help", "Help", 290)], day(2028, 2, 29), { now });
    expect(p.spreads).toEqual([{ incomeId: "help", from: 0, to: 28, amount: 290 }]);
    expect(p.rows[0].total).toBe(290);
    addsUp(p, startOfDay(now));
  });

  it("this month's, once it came, is not spread again; last month's is let go", () => {
    const p = run([undatedIncome("help", "Help", 310)], day(2027, 1, 31), { actuals: actuals([came("help", "2026-12-01", 310, day(2026, 12, 10))]) });
    expect(statusOf(p, "help", "2026-11-01")).toMatchObject({ status: "assumed", plannedAmount: 0 });
    expect(statusOf(p, "help", "2026-12-01")?.status).toBe("received");
    expect(p.rows[0]).toMatchObject({ total: 310, occurrences: 1 });
    addsUp(p);
  });
});

describe("checked against what came", () => {
  it("what came is worth nothing more, whatever it brought — in one part or two", () => {
    const parts = [came("rent", "2026-12-05", 250, day(2026, 12, 7), { description: "First" }), came("rent", "2026-12-05", 130.5, day(2026, 12, 9))];
    const p = run([RENT], day(2027, 1, 31), { actuals: actuals(parts) });
    // 250 + 130,50 came where 400 was expected; the 19,50 short is not owed to the plan.
    expect(statusOf(p, "rent", "2026-12-05")).toMatchObject({ status: "received", amount: 400, plannedAmount: 0, matched: { amount: 380.5, date: day(2026, 12, 7), label: "First", manual: false, recorded: true } });
    expect([...p.claimed].sort()).toEqual(parts.map((t) => t.id).sort());
    expect(events(p)).toEqual(list([day(2027, 1, 5), "rent", 400]));
    addsUp(p);
  });

  it("said to have come: settled with no record, and nothing claimed", () => {
    const p = run([RENT], day(2026, 12, 31), { actuals: actuals([], { [incomeOccurrenceKey("rent", "2026-12-05")]: { state: "received", date: "2026-12-06" } }) });
    expect(statusOf(p, "rent", "2026-12-05")).toMatchObject({ status: "received", matched: { date: day(2026, 12, 6), amount: 400, label: "Rent", manual: true, recorded: undefined } });
    expect([p.claimed.size, p.rows[0].total]).toEqual([0, 0]);
  });

  it("late is held on today, up to 25 days; the day after that it is given up", () => {
    const at = (d: number) => monthlyIncome(`d${d}`, `${d}`, 100, d);
    const p = run([at(21), at(22), at(16)], day(2026, 12, 18), { actuals: actuals() });
    // 22 Nov is 25 days back and still owed; 21 Nov is 26 and is not. 16 Dec is a day late (its November is 31 days back).
    expect(p.events).toEqual([
      expect.objectContaining({ incomeId: "d22", amount: 100, date: TODAY, late: true, expected: day(2026, 11, 22) }),
      expect.objectContaining({ incomeId: "d16", amount: 100, date: TODAY, late: true, expected: day(2026, 12, 16) }),
    ]);
    expect(p.occurrences.map((o) => o.refId)).toEqual(["d22", "d16"]);
    addsUp(p);
  });

  it("a salary the bank reading may hold is asked about and counted nowhere, at any amount", () => {
    const p = run([SALARY, RENT], day(2027, 1, 31), { actuals: actuals([came("rent", "2026-12-05", 400, day(2026, 12, 5))], {}, { lastReadingAt: new Date(2026, 11, 21, 9) }) });
    expect(statusOf(p, "salary", "2026-12-31")).toMatchObject({ status: "unconfirmed", plannedAmount: 0, pay: true });
    expect(events(p)).toEqual(list([day(2027, 1, 31), "salary", 1450.35], [day(2027, 1, 5), "rent", 400]));
    addsUp(p);
  });

  it("another amount and another day for this time only; «not this time» is worth nothing", () => {
    const p = run([RENT], day(2027, 3, 31), {
      actuals: actuals([came("rent", "2026-12-05", 400, day(2026, 12, 5))], {
        [incomeOccurrenceKey("rent", "2027-01-05")]: { amount: 380.25, date: "2027-01-12" },
        [incomeOccurrenceKey("rent", "2027-02-05")]: { state: "skipped" },
      }),
    });
    expect(events(p)).toEqual(list([day(2027, 1, 12), "rent", 380.25], [day(2027, 3, 5), "rent", 400]));
    expect(p.rows[0]).toMatchObject({ total: 780.25, occurrences: 2, each: 400 });
    expect(statusOf(p, "rent", "2027-01-05")).toMatchObject({ overridden: true, amount: 400, plannedAmount: 380.25 });
    addsUp(p);
  });

  it("a yearly income comes once, on its own year's day", () => {
    const bonus: Income = { ...monthlyIncome("bonus", "Bonus", 700, 2), frequency: "yearly", month: 0 };
    const p = run([bonus], day(2028, 1, 1), { actuals: actuals() });
    expect(events(p)).toEqual(list([day(2027, 1, 2), "bonus", 700]));
  });

  it("agrees with «Έσοδα» about every time, one by one", () => {
    const incomes = [SALARY, RENT, monthlyIncome("allow", "Allowance", 70, 20)];
    const a = actuals([came("allow", "2026-11-20", 70, day(2026, 11, 28)), came("salary", "2026-11-30", 1450.35, day(2026, 11, 27))]);
    const p = run(incomes, day(2027, 2, 28), { actuals: a });
    const theirs = resolveIncomes(incomes, { transactions: a.transactions, overrides: {}, now: NOW }, incomeWindow(NOW).from, day(2027, 2, 28));
    const same: Record<string, string> = { arrived: "received", late: "late", due: "due", upcoming: "due", missed: "assumed" };
    for (const mine of p.occurrences) expect(mine.status, mine.key).toBe(same[theirs.find((s) => s.key === mine.key)!.state]);
    // By hand, still owed: December's rent, late; three salaries, two rents, three allowances ahead.
    expect(p.rows.map((r) => r.total)).toEqual([4351.05, 1200, 210]);
    addsUp(p);
  });
});

describe("switched off or archived", () => {
  it("switched off adds and asks nothing, still says how many times — and keeps its record its own", () => {
    const record = came("rent", "2026-12-05", 400, day(2026, 12, 5));
    const p = run([RENT, undatedIncome("help", "Help", 310)], day(2027, 2, 28), { actuals: actuals([record]), skipIds: new Set(["rent", "help"]) });
    expect([p.events, p.spreads, p.occurrences]).toEqual([[], [], []]);
    // Ahead: the rents of January and February; the help of December, January and February.
    expect(p.rows.map((r) => [r.id, r.enabled, r.total, r.occurrences])).toEqual([["rent", false, 0, 2], ["help", false, 0, 3]]);
    expect([...p.claimed]).toEqual([record.id]);
  });

  it("archived is no row at all, and its record is nobody's here", () => {
    const p = run([{ ...RENT, active: false }], day(2027, 2, 28), { actuals: actuals([came("rent", "2026-12-05", 400, day(2026, 12, 5))]) });
    expect([p.rows, p.events, p.claimed.size]).toEqual([[], [], 0]);
  });
});

describe("a time moved a long way (another day, «this time» on «Έσοδα»)", () => {
  // The rent due 5 November, put off to 20 January; the window runs to the end of January.
  const key = incomeOccurrenceKey("rent", "2026-11-05");
  const settled = came("rent", "2026-12-05", 400, day(2026, 12, 5));
  const putOff = actuals([settled], { [key]: { date: "2027-01-20" } });

  it("is still to come on «Έσοδα», on the day said", () => {
    const status = resolveIncomes([RENT], { transactions: putOff.transactions, overrides: putOff.overrides, now: NOW }, startOfMonth(addMonths(NOW, -12)), day(2027, 1, 31)).find((s) => s.key === key);
    expect(status).toMatchObject({ state: "upcoming", expected: 400, expectedDate: day(2027, 1, 20) });
  });

  // BUG: the look-back is measured from the day it was first due, not the day it was moved to, so its 400 is in no plan.
  it.fails("from before the look-back to a day in the window is counted on that day", () => {
    const p = run([RENT], day(2027, 1, 31), { actuals: putOff });
    expect(events(p).sort()).toEqual(list([day(2027, 1, 20), "rent", 400], [day(2027, 1, 5), "rent", 400]).sort());
  });

  // BUG, the other end: February's rent said to come on 30 January is past the window by its own day, so it is never looked at.
  it.fails("from after the end to a day in the window is counted on that day", () => {
    const early = actuals([settled], { [incomeOccurrenceKey("rent", "2027-02-05")]: { date: "2027-01-30" } });
    const p = run([RENT], day(2027, 1, 31), { actuals: early });
    expect(events(p).sort()).toEqual(list([day(2027, 1, 5), "rent", 400], [day(2027, 1, 30), "rent", 400]).sort());
  });
});
