import { describe, expect, it } from "vitest";
import { amountOwedNow, billCoverage, computeBillStatus, getPeriodOptions, monthForecast, paidInstallments, unpaidParts } from "./billsUtils";
import { nextPayment, partAmount } from "./payPeriods";
import { maxInstalments } from "./billForm";
import { billOccurrences } from "../plannerPage/plannerUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// Instalments that do not go by the book: paid over the odds, split anew midway, paid for before the bill was added,
// running past the end of the year. What is still asked for is worked out again here from the money alone.

const makeBill = (over: Partial<Bill> = {}): Bill =>
  ({
    id: "b", userId: "u", name: "Bill", amount: 360, categoryId: "c", frequency: "yearly", dueMonth: 9, dueDay: 5, installmentCount: 3, isActive: true,
    anchorDate: new Date(2026, 0, 1), createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), ...over,
  }) as Bill;

const pay = (index: number, amount: number, periodKey = "2026", paidDate = new Date(2026, 8, 1)): BillPayment =>
  ({ id: `${periodKey}-${index}-${amount}`, userId: "u", billId: "b", periodKey, installmentIndex: index, amount, paidDate, createdAt: paidDate }) as BillPayment;

const cents = (n: number) => Math.round(n * 100);
const NOW = new Date(2026, 8, 20);

describe("a part paid over the odds", () => {
  // 360 in three; October's part paid with 140, November's with 120: 100 left for December.
  const status = computeBillStatus(makeBill(), [pay(0, 140), pay(1, 120)], NOW);

  it("leaves less for the last one, the same figure on every screen", () => {
    expect(monthForecast([status], NOW, 3).total).toBe(100);
    expect(billOccurrences(status, NOW, new Date(2026, 11, 31)).map((o) => o.amount)).toEqual([100]);
    expect(billCoverage(status, [2026], NOW)[11].installment?.amount).toBe(100);
    expect(nextPayment(status, undefined, NOW).amount).toBe(100);
    expect(partAmount(status, "2026", 2)).toBe(100);
    const january = new Date(2027, 0, 2);
    expect(amountOwedNow({ ...status, currentPeriodKey: "2027" }, january)).toBe(100);
  });

  it("asks nothing more once the money is all in", () => {
    const all = computeBillStatus(makeBill(), [pay(0, 360)], NOW);
    expect([1, 2, 3].map((m) => monthForecast([all], NOW, m).total)).toEqual([0, 0, 0]);
    expect(billOccurrences(all, NOW, new Date(2026, 11, 31))).toEqual([]);
  });

  it("whatever was paid, the parts still asked for never add up to more than what is missing", () => {
    for (const count of [2, 3, 4, 7, 12]) {
      for (const total of [100, 360, 99.99]) {
        for (const paid of [0, 10, 33.33, 60, 140, 400]) {
          const bill = makeBill({ installmentCount: count, amount: total });
          const parts = [...unpaidParts(bill, paid ? [pay(0, paid)] : [], "2026", total)];
          const asked = parts.reduce((sum, [, amount]) => sum + cents(amount), 0);
          const missing = Math.max(cents(total) - cents(paid), 0);
          const shares = cents(total) - (paid ? cents(Math.round((total / count) * 100) / 100) : 0);
          expect(asked, `${total} in ${count}, ${paid} paid`).toBe(Math.min(missing, shares));
          expect(parts.length).toBe(paid ? count - 1 : count);
        }
      }
    }
  });
});

describe("split into fewer parts after some were paid", () => {
  // Four of 90, the 2nd to the 4th paid; then three parts.
  const bill = makeBill({ installmentCount: 3 });
  const payments = [pay(1, 90), pay(2, 90), pay(3, 90)];

  it("the part never paid is still owed, by every reader", () => {
    const status = computeBillStatus(bill, payments, NOW);
    expect([...paidInstallments(bill, payments, "2026")].sort()).toEqual([1, 2]);
    expect(status.isPaidThisPeriod).toBe(false);
    expect(status.nextInstallmentIndex).toBe(0);
    expect(status.outstandingAmount).toBe(90); // 360 − 270
    expect(getPeriodOptions(bill, payments, NOW, 1)[0].isPaid).toBe(false);
    expect(monthForecast([status], NOW, 1).total).toBe(90);
    expect(billCoverage(status, [2026], NOW)[9].status).toBe("partial");
  });

  it("all of them paid stays paid", () => {
    const status = computeBillStatus(bill, [pay(0, 90), ...payments], NOW);
    expect(status.isPaidThisPeriod).toBe(true);
    expect(status.outstandingAmount).toBe(0);
  });
});

describe("a payment from before the bill was added", () => {
  const paidIn2023 = pay(0, 360, "2023", new Date(2023, 9, 5));

  it.each([1, 3])("covers its own year, not the unlisted ones after it (%i part(s))", (installmentCount) => {
    const payments = Array.from({ length: installmentCount }, (_, i) => ({ ...paidIn2023, id: `p${i}`, installmentIndex: i, amount: 360 / installmentCount }));
    const status = computeBillStatus(makeBill({ installmentCount }), payments, NOW);
    const cells = billCoverage(status, [2023, 2024, 2025, 2026], NOW);
    const at = (year: number, month: number) => cells.find((c) => c.year === year && c.month === month)!;
    // October 2023 up to September 2024.
    expect(cells.filter((c) => c.status === "paid")).toHaveLength(12);
    expect(at(2023, 9).status).toBe("paid");
    expect(at(2024, 8).status).toBe("paid");
    expect([at(2023, 8), at(2024, 9), at(2025, 5), at(2026, 5)].map((c) => c.status)).toEqual(["none", "none", "none", "none"]);
    expect(at(2026, 9).status).toBe("future");
  });
});

describe("parts that run into the next year", () => {
  // Due 5 November in three: the last part is January's.
  const bill = makeBill({ dueMonth: 10, createdAt: new Date(2025, 0, 1), anchorDate: new Date(2025, 0, 1) });
  const JAN = new Date(2026, 0, 2);
  const start2025 = [pay(0, 120, "2025", new Date(2025, 10, 5)), pay(1, 120, "2025", new Date(2025, 11, 5))];

  it("January's is in the plan, as in the month's forecast", () => {
    const status = computeBillStatus(bill, start2025, JAN);
    expect(billOccurrences(status, JAN, new Date(2026, 1, 28)).map((o) => [o.date, o.amount])).toEqual([[new Date(2026, 0, 5), 120]]);
    expect(monthForecast([status], JAN, 0).total).toBe(120);
  });

  it("still there later in January, gone once paid", () => {
    const late = new Date(2026, 0, 20);
    expect(billOccurrences(computeBillStatus(bill, start2025, late), late, new Date(2026, 1, 28))).toHaveLength(1);
    const paid = [...start2025, pay(2, 120, "2025", new Date(2026, 0, 5))];
    expect(billOccurrences(computeBillStatus(bill, paid, late), late, new Date(2026, 1, 28))).toEqual([]);
  });

  it("nothing of a year from before the bill", () => {
    const added = { ...bill, createdAt: new Date(2026, 0, 1), anchorDate: new Date(2026, 0, 1) } as Bill;
    expect(billOccurrences(computeBillStatus(added, [], JAN), JAN, new Date(2026, 1, 28))).toEqual([]);
  });
});

it("a period holds one part a month, twelve at most", () => {
  expect(maxInstalments({ frequency: "monthly", intervalCount: 3 })).toBe(3);
  expect(maxInstalments({ frequency: "monthly", intervalCount: 24 })).toBe(12);
  expect(maxInstalments({ frequency: "yearly", intervalCount: 1 })).toBe(12);
});
