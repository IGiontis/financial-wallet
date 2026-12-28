import { describe, expect, it } from "vitest";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";
import { billOccurrences } from "../plannerPage/plannerUtils";
import { amountOwedNow, billOverdue, computeBillStatus, getBillGroup, isStoppedNow, monthForecast, restingNow, startsLater } from "./billsUtils";

// [bills:first-cycle]: nothing is asked before the first cycle, and a last part unpaid stays owed. Every screen's figure is
// held against the days the bill really asks for, written out by hand.

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);
const make = (over: Partial<Bill>): Bill =>
  ({ id: "b", userId: "u", name: "Νερό", amount: 60, categoryId: "c", frequency: "monthly", isActive: true, dueDay: 20, createdAt: day(2026, 11, 2), anchorDate: day(2026, 11, 1), updatedAt: day(2026, 11, 2), ...over }) as Bill;
const part = (index: number): BillPayment => ({ id: `p${index}`, userId: "u", billId: "b", periodKey: "2026", installmentIndex: index, amount: 100, paidDate: day(2027, 1, 5), createdAt: day(2027, 1, 5) });

/** On every day of the stretch: what is late, what is owed by today, what the plan asks to `to`, and what each month's forecast has still to pay. */
function eachDay(bill: Bill, payments: BillPayment[], from: Date, to: Date, asks: [due: Date, amount: number][], grace = 0) {
  const total = (list: [Date, number][]) => list.reduce((sum, [, amount]) => sum + amount, 0);
  for (let now = from; now <= to; now = day(now.getFullYear(), now.getMonth() + 1, now.getDate() + 1)) {
    const at = now.toDateString();
    const status = computeBillStatus(bill, payments, now);
    const lastDay = (due: Date) => day(due.getFullYear(), due.getMonth() + 1, due.getDate() + grace);
    expect([at, "late", billOverdue(status, now).total]).toEqual([at, "late", total(asks.filter(([due]) => lastDay(due) < now))]);
    expect([at, "owed", amountOwedNow(status, now)]).toEqual([at, "owed", total(asks.filter(([due]) => due <= now))]);
    expect([at, "plan", billOccurrences(status, now, to).reduce((sum, o) => sum + o.amount, 0)]).toEqual([at, "plan", total(asks)]);
    expect([at, "month", monthForecast([status], now, 0).total]).toEqual([at, "month", total(asks.filter(([due]) => due.getMonth() === now.getMonth() && due.getFullYear() === now.getFullYear()))]);
  }
}

describe("a bill whose first cycle is still to come", () => {
  it("every two months from January: nothing in November or December, with grace or without", () => {
    for (const graceDays of [0, 10])
      eachDay(make({ intervalCount: 2, anchorDate: day(2027, 1, 1), graceDays }), [], day(2026, 11, 2), day(2027, 4, 5), [[day(2027, 1, 20), 60], [day(2027, 3, 20), 60]], graceDays);
  });

  it("every two weeks, from the week of 1 January", () => {
    // Mondays: 28 December, 11 and 25 January.
    eachDay(make({ frequency: "weekly", intervalCount: 2, dueDay: 1, anchorDate: day(2027, 1, 1) }), [], day(2026, 11, 2), day(2027, 1, 31), [[day(2026, 12, 28), 60], [day(2027, 1, 11), 60], [day(2027, 1, 25), 60]]);
  });

  it("every two years, from 2028", () => {
    eachDay(make({ frequency: "yearly", intervalCount: 2, dueMonth: 2, anchorDate: day(2028, 1, 1) }), [], day(2028, 1, 1), day(2028, 4, 5), [[day(2028, 3, 20), 60]]);
    expect(computeBillStatus(make({ frequency: "yearly", intervalCount: 2, dueMonth: 2, anchorDate: day(2028, 1, 1) }), [], day(2026, 11, 2)).nextDueDate).toEqual(day(2028, 3, 20));
  });

  it("reads as one that starts later, until it does", () => {
    const water = make({ intervalCount: 2, anchorDate: day(2027, 1, 1) });
    const november = computeBillStatus(water, [], day(2026, 11, 25));
    expect(november).toMatchObject({ nextDueDate: day(2027, 1, 20), outstandingAmount: 0 });
    expect(startsLater(water, day(2026, 11, 25))).toEqual(day(2027, 1, 1));
    expect([restingNow(november, day(2026, 11, 25)), getBillGroup(november, day(2026, 11, 25))]).toEqual([true, "upcoming"]);
    expect([startsLater(water, day(2027, 1, 1)), isStoppedNow(water, day(2027, 1, 1))]).toEqual([undefined, false]);
  });

  it("the later of its two starts holds", () => {
    const from = (startsOn: string) => startsLater(make({ intervalCount: 2, anchorDate: day(2027, 1, 1), startsOn }), day(2026, 11, 25));
    expect([from("2026-12"), from("2027-05")]).toEqual([day(2027, 1, 1), day(2027, 5, 1)]);
  });

  it("a plain monthly bill never looks at it", () => {
    expect(startsLater(make({ anchorDate: day(2027, 1, 1) }), day(2026, 11, 25))).toBeUndefined();
  });
});

describe("a year in three parts, added after the first two", () => {
  const tax = make({ amount: 300, frequency: "yearly", installmentCount: 3, dueMonth: 10, createdAt: day(2027, 1, 5), anchorDate: day(2027, 1, 1) });

  it("the last part is owed until it is paid", () => {
    eachDay(tax, [part(0), part(1)], day(2027, 1, 5), day(2027, 6, 30), [[day(2027, 1, 20), 100]]);
    eachDay(tax, [part(0), part(1), part(2)], day(2027, 1, 5), day(2027, 6, 30), []);
  });

  it("a part from before it was added, not recorded, is no debt", () => {
    eachDay(tax, [part(0)], day(2027, 1, 5), day(2027, 6, 30), [[day(2027, 1, 20), 100]]);
  });

  it("with nothing recorded for that year, it asks for nothing of it", () => {
    eachDay(tax, [], day(2027, 1, 5), day(2027, 6, 30), []);
  });
});
