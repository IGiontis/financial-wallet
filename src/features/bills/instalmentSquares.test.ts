import { describe, expect, it } from "vitest";
import { billCoverage, billOverdue, computeBillStatus, installmentAmount, installmentIntervalOptions, monthForecast, paidThisPeriod } from "./billsUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// The squares of a bill's year calendar: what each instalment says was paid or is asked, its state, and the payment it
// opens. Figures by hand, then against the late list and the month forecast, which walk the instalments on their own.

const makeBill = (over: Partial<Bill>): Bill =>
  ({
    id: "b", userId: "u", name: "Bill", amount: 100, categoryId: "c", frequency: "yearly", dueMonth: 9, dueDay: 31, isActive: true,
    anchorDate: new Date(2025, 0, 1), createdAt: new Date(2025, 0, 1), updatedAt: new Date(2025, 0, 1), ...over,
  }) as Bill;

const pay = (id: string, periodKey: string, installmentIndex: number | undefined, amount: number, paidDate: Date): BillPayment =>
  ({ id, userId: "u", billId: "b", periodKey, installmentIndex, amount, paidDate, createdAt: paidDate }) as BillPayment;

/** One square as a line: part, state, amount, day of the month it falls on, payment opened. */
const reader = (bill: Bill, payments: BillPayment[], now: Date) => {
  const cells = billCoverage(computeBillStatus(bill, payments, now), [2025, 2026, 2027], now);
  const at = (year: number, month: number) => cells.find((c) => c.year === year && c.month === month - 1)!;
  return {
    part: (year: number, month: number) => {
      const { installment: i, payment } = at(year, month);
      return i && [`${i.index + 1}/${i.count}`, i.status, i.amount, i.dueDate.getDate(), payment?.id];
    },
    month: (year: number, month: number) => [at(year, month).status, at(year, month).amount, at(year, month).payment?.id],
  };
};

describe("instalment squares, by hand", () => {
  // €100 in three: 33.33 + 33.33 + 33.34. Due 31 October, 30 November, 31 December, five days' grace.
  const tax = makeBill({ installmentCount: 3, graceDays: 5 });
  // November in two goes: 20.00 + 13.40 = 33.40, the second on 9 December.
  const first = pay("first", "2026", 1, 20, new Date(2026, 10, 30));
  const rest = pay("rest", "2026", 1, 13.4, new Date(2026, 11, 9));

  it.each([["oldest first", [first, rest]], ["newest first", [rest, first]]])("each part has its own amount, state and payment (%s)", (_, payments) => {
    const { part, month } = reader(tax, payments, new Date(2026, 11, 20));
    expect(part(2026, 10)).toEqual(["1/3", "overdue", 33.33, 31, undefined]);
    expect(part(2026, 11)).toEqual(["2/3", "paid", 33.4, 30, "rest"]);
    expect(part(2026, 12)).toEqual(["3/3", "due", 33.27, 31, undefined]); // 100 − 33.33 − 33.40
    // The months behind them: all that was paid so far, opening the latest.
    expect(part(2027, 1)).toBeUndefined();
    expect(month(2027, 1)).toEqual(["partial", 33.4, "rest"]);
  });

  it("a part is late the day after its deadline, not on it", () => {
    // 31 October + 5 days = 5 November.
    expect(reader(tax, [], new Date(2026, 10, 5, 23)).part(2026, 10)?.[1]).toBe("due");
    expect(reader(tax, [], new Date(2026, 10, 6)).part(2026, 10)?.[1]).toBe("overdue");
    expect(reader(tax, [], new Date(2026, 10, 6)).part(2026, 12)?.[1]).toBe("future");
  });

  it("parts that run into the next year stay with their own period", () => {
    // Every six months from September, €90 in three, every second month: 10 September, 10 November, 10 January.
    const water = makeBill({ amount: 90, frequency: "monthly", intervalCount: 6, dueDay: 10, dueMonth: undefined, anchorDate: new Date(2025, 8, 1), installmentCount: 3, installmentIntervalMonths: 2 });
    const { part, month } = reader(water, [pay("jan", "2026-09", 2, 31, new Date(2027, 0, 9)), pay("mar", "2027-03", 0, 29, new Date(2027, 2, 10))], new Date(2027, 2, 20));
    // 90 − 31 paid in January = 59 left: 30 for September, 29 for November.
    expect(part(2026, 9)).toEqual(["1/3", "overdue", 30, 10, undefined]);
    expect(part(2026, 11)).toEqual(["2/3", "overdue", 29, 10, undefined]);
    expect(part(2027, 1)).toEqual(["3/3", "paid", 31, 10, "jan"]);
    expect(month(2027, 2)).toEqual(["partial", 31, "jan"]);
    expect(part(2027, 3)).toEqual(["1/3", "paid", 29, 10, "mar"]);
  });

  it("paid in four and split in two since: the last part holds the rest", () => {
    const paid = [27, 25, 24, 26].map((amount, i) => pay(`p${i}`, "2026", i, amount, new Date(2026, 9 + i, 1)));
    const { part, month } = reader(makeBill({ installmentCount: 2 }), paid, new Date(2027, 1, 1));
    expect(part(2026, 10)).toEqual(["1/2", "paid", 27, 31, "p0"]);
    expect(part(2026, 11)).toEqual(["2/2", "paid", 75, 30, "p3"]); // 25 + 24 + 26
    expect(month(2027, 3)).toEqual(["paid", 102, "p3"]); // 27 + 75
  });

  it("a paused year asks nothing, but keeps what was paid in it", () => {
    const { part } = reader({ ...tax, pause: { from: "2026-10" } } as Bill, [pay("kept", "2026", 0, 33.33, new Date(2026, 9, 31))], new Date(2027, 1, 1));
    expect(part(2026, 10)).toEqual(["1/3", "paid", 33.33, 31, "kept"]);
    expect(part(2026, 11)).toEqual(["2/3", "paused", undefined, 30, undefined]);
  });

  // €360 in three from 5 October 2025: 5 October, 5 November, 5 December, €120 each. Today 20 December 2026.
  const gym = makeBill({ amount: 360, dueDay: 5, installmentCount: 3 });
  const today = new Date(2026, 11, 20);
  const lateParts = (bill: Bill, payments: BillPayment[]) => billOverdue(computeBillStatus(bill, payments, today), today).items.filter((i) => i.periodKey === "2025");

  it("a year paid in one go and split since is not late: 360 − 360 = 0", () => {
    const whole = [pay("whole", "2025", undefined, 360, new Date(2025, 9, 5))];
    const { part } = reader(gym, whole, today);
    expect(part(2025, 10)).toEqual(["1/3", "paid", 360, 5, "whole"]);
    expect(part(2025, 11)).toEqual(["2/3", "partial", 360, 5, undefined]);
    expect(part(2025, 12)).toEqual(["3/3", "partial", 360, 5, undefined]);
    expect(lateParts(gym, whole)).toEqual([]);
  });

  it("a year from before the bill was added is not late, however much of it was filed", () => {
    const added = { ...gym, anchorDate: new Date(2026, 2, 1), createdAt: new Date(2026, 2, 1) };
    const filed = [pay("oct", "2025", 0, 120, new Date(2025, 9, 5))];
    expect(reader(added, filed, today).part(2025, 11)).toEqual(["2/3", "partial", 120, 5, undefined]);
    expect(lateParts(added, filed)).toEqual([]);
  });

  it("a late part after overpaid ones asks what is left: 360 − 130 − 130 = 100", () => {
    const over = [pay("oct", "2025", 0, 130, new Date(2025, 9, 5)), pay("nov", "2025", 1, 130, new Date(2025, 10, 5))];
    expect(reader(gym, over, today).part(2025, 12)).toEqual(["3/3", "overdue", 100, 5, undefined]);
  });

  it("a bill paid in one go, in two payments: their sum to the cent, opening the later", () => {
    const rent = makeBill({ frequency: "monthly", dueDay: 1, dueMonth: undefined, amount: 500 });
    const half = pay("half", "2026-10", undefined, 110.1, new Date(2026, 9, 1));
    const other = pay("other", "2026-10", undefined, 220.2, new Date(2026, 9, 8));
    for (const payments of [[half, other], [other, half]]) expect(reader(rent, payments, new Date(2026, 9, 20)).month(2026, 10)).toEqual(["paid", 330.3, "other"]);
  });
});

it("the squares agree with the late list, the month forecast and what was paid this period", () => {
  let seed = 90;
  const int = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let late = 0;
  let paid = 0;

  for (let run = 0; run < 120; run++) {
    const shape = [{ frequency: "yearly" as const, dueMonth: int(12) }, { frequency: "monthly" as const, intervalCount: 6, dueMonth: undefined }][int(2)];
    const installmentCount = 2 + int(5);
    const spacings = installmentIntervalOptions({ ...shape, installmentCount });
    const bill = makeBill({ ...shape, amount: 6 + int(90000) / 100, dueDay: 1 + int(31), graceDays: int(3) * 13, installmentCount, installmentIntervalMonths: spacings[int(spacings.length)], ...(int(4) === 0 ? { pause: { from: "2026-03", to: "2026-08" } } : {}) });
    const now = new Date(2026, int(12), 1 + int(28), 10);
    const keys = bill.frequency === "yearly" ? ["2025", "2026"] : ["2025-01", "2025-07", "2026-01", "2026-07"];
    const payments = keys.flatMap((key) => Array.from({ length: installmentCount }, (_, i) => i).filter(() => int(2)).map((i) => pay(`${key}#${i}`, key, i, installmentAmount(bill, bill.amount, i), new Date(2026, int(12), 1 + int(28)))));
    const status = computeBillStatus(bill, payments, now);

    const squares = billCoverage(status, [2025, 2026, 2027], now).filter((c) => c.installment);
    const line = (key: string | undefined, index: number | undefined, amount: number | undefined) => `${key}#${index} ${amount?.toFixed(2)}`;
    const lines = (state: string) => squares.filter((c) => c.installment!.status === state).map((c) => line(c.periodKey, c.installment!.index, c.installment!.amount));

    expect(lines("overdue")).toEqual(billOverdue({ ...status, deadline: undefined }, now).items.map((i) => line(i.periodKey, i.installmentIndex, i.amount)));

    for (let offset = -now.getMonth() - 12; offset < 24 - now.getMonth(); offset++) {
      const { items, monthStart } = monthForecast([status], now, offset);
      const here = squares.filter((c) => c.year === monthStart.getFullYear() && c.month === monthStart.getMonth() && c.installment!.status !== "paused");
      expect(here.map((c) => [line(c.periodKey, c.installment!.index, c.installment!.amount), c.payment?.paidDate])).toEqual(items.map((i) => [line(i.periodKey, i.installmentIndex, i.amount), i.paidDate]));
    }

    // Each paid square opens the payment filed for that very part.
    for (const c of squares) expect(c.payment?.id).toBe(c.installment!.status === "paid" ? `${c.periodKey}#${c.installment!.index}` : undefined);
    const mine = squares.filter((c) => c.periodKey === status.currentPeriodKey && c.payment);
    expect(mine.reduce((sum, c) => sum + c.installment!.amount!, 0)).toBeCloseTo(paidThisPeriod(status), 6);

    late += lines("overdue").length;
    paid += lines("paid").length;
  }
  // The bills drawn really had both.
  expect(late).toBeGreaterThan(100);
  expect(paid).toBeGreaterThan(100);
});
