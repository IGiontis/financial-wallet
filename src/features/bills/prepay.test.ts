import { describe, it, expect } from "vitest";
import {
  averagePaidAmount,
  billCoverage,
  billCoverageYears,
  billOverdue,
  computeBillStatus,
  getPeriodOptions,
  mainPayment,
  monthForecast,
  outstandingTotal,
  paidAmountRange,
  paidThisPeriod,
  paymentToUndo,
  periodPaidAmount,
} from "./billsUtils";
import { billOccurrences } from "../plannerPage/plannerUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// Many periods paid at once (`[bill:prepay]`): the whole amount on the latest one, with the one expense, and a 0-row per
// other period. The second way: the same periods paid one by one at their share, which every screen must read alike.

const NOW = new Date(2026, 11, 25, 12); // 25 December 2026

const rent = (extra: Partial<Bill> = {}): Bill =>
  ({ id: "rent", userId: "u1", name: "Rent", amount: 500, categoryId: "home", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2026, 0, 1), createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), ...extra }) as Bill;

const single = (periodKey: string, amount: number, paidDate = NOW): BillPayment => ({ id: `s-${periodKey}`, userId: "u1", billId: "rent", periodKey, amount, paidDate, createdAt: paidDate, transactionId: `t-${periodKey}` });

/** What `markBillCleared` stores with `together`: `keys` oldest first. */
const prepaid = (keys: string[], amount: number, paidDate = NOW, id = "pre"): BillPayment[] => {
  const covered = keys.slice(0, -1);
  return [
    ...covered.map((periodKey) => ({ id: `${id}-${periodKey}`, userId: "u1", billId: "rent", periodKey, amount: 0, paidDate, createdAt: paidDate, coveredBy: id, together: true })),
    { id, userId: "u1", billId: "rent", periodKey: keys[keys.length - 1], amount, paidDate, createdAt: paidDate, transactionId: "tx", covers: covered.map((k) => `${id}-${k}`), together: true },
  ];
};
const months = (year: number, from = 1, to = 12) => Array.from({ length: to - from + 1 }, (_, i) => `${year}-${String(from + i).padStart(2, "0")}`);
const DECEMBER = single("2026-12", 500, new Date(2026, 11, 5));
const YEAR = months(2027);

describe("what «Undo payment» takes back", () => {
  const undone = (payments: BillPayment[]) => paymentToUndo(computeBillStatus(rent(), payments, NOW))?.id;

  it("is this period's payment, or the one for many periods that settled it", () => {
    expect(undone([DECEMBER, single("2026-11", 500, new Date(2026, 10, 5))])).toBe(DECEMBER.id);
    expect(undone(prepaid(["2026-12", ...YEAR], 6500))).toBe("pre");
    expect(undone([])).toBeUndefined();
  });
});

describe("the share of each period", () => {
  it("adds up to the amount paid to the cent, the odd ones on the row that carries it", () => {
    // 1.000 for three: 333,33 + 333,33 + 333,34. By hand, 3 × 333,33 = 999,99, one cent short.
    const rows = prepaid(months(2027, 1, 3), 1000);
    expect(rows.map((p) => periodPaidAmount(p, rows))).toEqual([333.33, 333.33, 333.34]);
    // Any other amount too, in whole cents.
    for (const [n, amount] of [[7, 100], [12, 5800], [24, 11999.99], [36, 0.37]] as const) {
      const some = prepaid([...months(2027), ...months(2028), ...months(2029)].slice(0, n), amount);
      expect(some.reduce((cents, p) => cents + Math.round(periodPaidAmount(p, some) * 100), 0)).toBe(Math.round(amount * 100));
    }
  });

  it("leaves a clearing and an ordinary payment at what they say", () => {
    const clearing = prepaid(months(2026, 9, 12), 96).map((p) => ({ ...p, together: undefined }));
    expect(clearing.map((p) => periodPaidAmount(p, clearing))).toEqual([0, 0, 0, 96]);
    expect(periodPaidAmount(DECEMBER, [DECEMBER])).toBe(500);
  });
});

describe("a year of rent paid at once reads as twelve months paid one by one", () => {
  const together = computeBillStatus(rent(), [DECEMBER, ...prepaid(YEAR, 6000)], NOW);
  const oneByOne = computeBillStatus(rent(), [DECEMBER, ...YEAR.map((k) => single(k, 500))], NOW);

  it("in every month's forecast: 500 paid, nothing to pay, and 500 to pay after the year", () => {
    for (let offset = -1; offset <= 14; offset++) {
      const [a, b] = [together, oneByOne].map((bill) => monthForecast([bill], NOW, offset));
      expect([a.prepaid, a.total, a.prepaidCount], `month ${offset}`).toEqual([b.prepaid, b.total, b.prepaidCount]);
    }
    // By hand: December's own 500, twelve of 500 = 6.000, then January 2028 is owed.
    const paidIn = (offset: number) => monthForecast([together], NOW, offset).prepaid;
    expect(paidIn(0)).toBe(500);
    expect(Array.from({ length: 12 }, (_, i) => paidIn(i + 1)).reduce((s, n) => s + n, 0)).toBe(6000);
    expect(monthForecast([together], NOW, 13)).toMatchObject({ prepaid: 0, total: 500 });
  });

  it("in the bill's own state: paid through December 2027, next on 5 January 2028", () => {
    expect(together).toMatchObject({ isPaidThisPeriod: true, paidAheadCount: 12, paidThrough: new Date(2027, 11, 31), nextDueDate: new Date(2028, 0, 5), outstandingAmount: 0 });
    for (const field of ["paidAheadCount", "nextDueDate", "deadline", "averagePaidAmount", "monthlyEquivalent", "outstandingAmount", "paidThrough"] as const) expect(together[field], field).toEqual(oneByOne[field]);
    // The newest payment is the one with the money, not a covered month at 0.
    expect(together.payments[0]).toMatchObject({ id: "pre", amount: 6000 });
  });

  it("in the average and the range: 500 a month, not 6.000 nor 0", () => {
    expect(averagePaidAmount(together.payments)).toBe(500);
    expect(paidAmountRange(together.payments)).toEqual({ min: 500, max: 500 });
  });

  it("in the calendar: every square paid at 500, and the years drawn reach the last one paid", () => {
    expect(billCoverage(together, [2027], NOW).map((c) => [c.status, c.amount])).toEqual(YEAR.map(() => ["paid", 500]));
    expect(billCoverageYears(together, NOW)).toContain(2027);
    const long = computeBillStatus(rent(), prepaid([...months(2027), ...months(2028), ...months(2029)], 18000), NOW);
    expect(billCoverageYears(long, NOW)).toEqual([2024, 2025, 2026, 2027, 2028, 2029]);
  });

  it("in the planner: nothing of 2027 is asked for again", () => {
    const end = new Date(2028, 1, 28);
    // Added in December: nothing older is owed.
    const daysOf = (bill: typeof together) => billOccurrences({ ...bill, createdAt: NOW }, NOW, end).map((o) => o.date);
    const days = daysOf(together);
    expect(days).toEqual([new Date(2028, 0, 5), new Date(2028, 1, 5)]);
    expect(days).toEqual(daysOf(oneByOne));
  });

  it("with a discount: 5.700 is 475 a month, and still the one expense of 5.700", () => {
    const rows = prepaid(YEAR, 5700);
    const bill = computeBillStatus(rent(), [DECEMBER, ...rows], NOW);
    expect(monthForecast([bill], NOW, 3).prepaid).toBe(475);
    expect(rows.reduce((sum, p) => sum + p.amount, 0)).toBe(5700);
    expect(rows.filter((p) => p.transactionId)).toHaveLength(1);
  });

  it("corrected to 5.400 on another day, every month follows with nothing written on the others", () => {
    const day = new Date(2026, 11, 20);
    const rows = prepaid(YEAR, 6000).map((p) => (p.id === "pre" ? { ...p, amount: 5400, paidDate: day } : p));
    const bill = computeBillStatus(rent(), [DECEMBER, ...rows], NOW);
    const item = monthForecast([bill], NOW, 1).items[0];
    // 5.400 / 12 = 450.
    expect([item.amount, item.paidDate]).toEqual([450, day]);
    expect(bill.payments.every((p) => p.id === DECEMBER.id || p.paidDate === day)).toBe(true);
  });

  it("deleted, every month it covered is unpaid again", () => {
    const left = [DECEMBER, ...prepaid(YEAR, 6000)].filter((p) => p.id !== "pre" && p.coveredBy !== "pre");
    const bill = computeBillStatus(rent(), left, NOW);
    expect(bill.nextDueDate).toEqual(new Date(2027, 0, 5));
    expect(bill.paidThrough).toBeUndefined();
    expect(monthForecast([bill], NOW, 1)).toMatchObject({ prepaid: 0, total: 500 });
  });
});

describe("the current month among those paid at once", () => {
  it("is paid at its share, in the month's figure and the card's", () => {
    const bill = computeBillStatus(rent(), prepaid(["2026-12", ...months(2027, 1, 2)], 1500), NOW);
    expect(paidThisPeriod(bill)).toBe(500);
    expect(bill.outstandingAmount).toBe(0);
    expect(outstandingTotal([bill])).toBe(0);
    expect(mainPayment(bill.payment!, bill.payments)).toMatchObject({ id: "pre", amount: 1500 });
  });
});

describe("paused, scattered and longer periods", () => {
  it("a run goes over a pause, which asks for nothing, and stops at an unpaid month", () => {
    // Off February and March; January, April, May paid, June not, July paid.
    const bill = computeBillStatus(rent({ pause: { from: "2027-02", to: "2027-03" } }), [DECEMBER, ...prepaid(["2027-01", "2027-04", "2027-05", "2027-07"], 2000)], NOW);
    expect(bill).toMatchObject({ paidAheadCount: 3, paidThrough: new Date(2027, 4, 31), nextDueDate: new Date(2027, 5, 5) });
    expect(monthForecast([bill], NOW, 2)).toMatchObject({ prepaid: 0, total: 0 });
    // 2.000 for four months: 500 in July as well, beyond the gap.
    expect(monthForecast([bill], NOW, 7).prepaid).toBe(500);
  });

  it("paid ahead while in a pause: next is after the paid ones, not when the pause ends", () => {
    // The summer house: off November to March, April to June already paid.
    const bill = computeBillStatus(rent({ pause: { from: "2026-11", to: "2027-03" }, createdAt: NOW }), prepaid(months(2027, 4, 6), 1500), NOW);
    expect(bill).toMatchObject({ isPaidThisPeriod: false, outstandingAmount: 0, paidAheadCount: 3, paidThrough: new Date(2027, 5, 30), nextDueDate: new Date(2027, 6, 5) });
    expect(billOccurrences(bill, NOW, new Date(2027, 7, 30)).map((o) => o.date)).toEqual([new Date(2027, 6, 5), new Date(2027, 7, 5)]);
  });

  it("stopped for good, it ends: no walk without an end, no next date", () => {
    const bill = computeBillStatus(rent({ pause: { from: "2027-03" } }), [DECEMBER, ...prepaid(months(2027, 1, 2), 1000)], NOW);
    expect(bill).toMatchObject({ paidAheadCount: 2, paidThrough: new Date(2027, 1, 28), nextDueDate: undefined });
  });

  it("every two months, over the year's end: periods, not months", () => {
    // From November 2026: Nov–Dec, Jan–Feb, … six of them are a year.
    const keys = ["2026-11", "2027-01", "2027-03", "2027-05", "2027-07", "2027-09"];
    const bill = computeBillStatus(rent({ intervalCount: 2, anchorDate: new Date(2026, 10, 1), createdAt: new Date(2026, 10, 1) }), prepaid(keys, 3000), NOW);
    expect(bill).toMatchObject({ isPaidThisPeriod: true, paidAheadCount: 5, paidThrough: new Date(2027, 9, 31), nextDueDate: new Date(2027, 10, 5) });
    // 3.000 / 6 = 500 in each due month, nothing in the months between.
    expect([1, 2, 3].map((m) => monthForecast([bill], NOW, m).prepaid)).toEqual([500, 0, 500]);
  });

  it("three years of an insurance", () => {
    const bill = computeBillStatus(rent({ frequency: "yearly", dueMonth: 2, dueDay: 10, amount: 180 }), [single("2026", 180, new Date(2026, 2, 10)), ...prepaid(["2027", "2028", "2029"], 540)], NOW);
    expect(bill).toMatchObject({ paidAheadCount: 3, paidThrough: new Date(2029, 11, 31), nextDueDate: new Date(2030, 2, 10) });
    // March 2027 is 3 months on: 540 / 3.
    expect(monthForecast([bill], NOW, 3).prepaid).toBe(180);
  });

  it("weeks across the new year", () => {
    const bill = computeBillStatus(rent({ frequency: "weekly", dueDay: 1, amount: 20 }), prepaid(["2026-W52", "2026-W53", "2027-W01"], 60), NOW);
    // The third week ends on Sunday 10 January 2027.
    expect(bill).toMatchObject({ isPaidThisPeriod: true, paidAheadCount: 2, paidThrough: new Date(2027, 0, 10), nextDueDate: new Date(2027, 0, 11) });
  });

  it("late months paid at once are late no more, and an older one left out still is", () => {
    // October, November and December unpaid; the last two paid now.
    const paid = computeBillStatus(rent(), [...months(2026, 1, 9).map((k) => single(k, 500)), ...prepaid(["2026-11", "2026-12"], 1000)], NOW);
    expect(billOverdue(paid, NOW).items.map((i) => i.periodKey)).toEqual(["2026-10"]);
    expect(billOverdue(paid, NOW).total).toBe(500);
  });

  it("split in instalments since: the months paid whole ask for nothing more", () => {
    const bill = computeBillStatus(rent({ installmentCount: 2, frequency: "yearly", dueMonth: 0, amount: 500 }), prepaid(["2026", "2027"], 1000), NOW);
    // 2026 is a covered row, 0 as stored: read as that, its second part would be asked for.
    expect(bill.outstandingAmount).toBe(0);
    expect(billOverdue(bill, NOW).total).toBe(0);
  });
});

describe("a period's last day", () => {
  it("is the day before the next one, the week the clocks change too", () => {
    const march = getPeriodOptions(rent(), [], new Date(2026, 2, 10), 1)[0];
    expect(march.end).toEqual(new Date(2026, 2, 31));
  });
});
