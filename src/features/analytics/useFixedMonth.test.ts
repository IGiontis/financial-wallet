import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useFixedMonth } from "./useFixedMonth";
import { computeBillStatus } from "../bills/billsUtils";
import { monthlyIncome, monthlySalary } from "../../test/incomes";
import type { Bill, BillPayment, Transaction } from "../../shared/types/IndexTypes";

// The fixed part of the month, on the last day of one year and the first of the next.

const page = vi.hoisted(() => ({ incomes: [] as unknown[], bills: undefined as unknown[] | undefined, said: {} as unknown }));
vi.mock("../incomes/useIncomes", () => ({ useIncomeList: () => ({ incomes: page.incomes }) }));
vi.mock("../bills/useBills", () => ({ useBills: () => ({ data: page.bills }) }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceSetting: () => [page.said, vi.fn()] }));

const DECEMBER = new Date(2026, 11, 31, 9);
const JANUARY = new Date(2027, 0, 1, 9);

const INCOMES = [
  monthlySalary(1500, 28),
  monthlyIncome("rent", "Rent", 300, 5),
  monthlyIncome("work", "Lessons", 200, 1),
  monthlyIncome("bonus", "Bonus", 800, 20, { frequency: "yearly", month: 11 }),
];
const came = (incomeId: string | undefined, incomeDue: string | undefined, amount: number, date: Date): Transaction =>
  ({ id: `${incomeId}-${incomeDue}`, userId: "u", type: "income", amount, categoryId: "c", description: "", date, createdAt: date, updatedAt: date, incomeId, incomeDue }) as Transaction;
const RECORDS = [
  came("rent", "2026-12-05", 290.5, new Date(2026, 11, 5)),
  came("work", "2026-12-01", 200, new Date(2026, 11, 1)),
  // January's lessons, paid on 30 December: January's.
  came("work", "2027-01-01", 210, new Date(2026, 11, 30)),
  // Typed by hand, no «Arrived»: not one of the fixed incomes.
  came(undefined, undefined, 99, new Date(2026, 11, 10)),
];

const bill = (id: string, amount: number, over: Partial<Bill>, paid: [periodKey: string, amount: number, date: Date][] = []) => (now: Date) =>
  computeBillStatus(
    { id, userId: "u", name: id, amount, categoryId: "c", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2026, 10, 1), createdAt: new Date(2026, 10, 1), updatedAt: new Date(2026, 10, 1), ...over } as Bill,
    paid.map(([periodKey, was, paidDate]) => ({ id: `${id}-${periodKey}`, userId: "u", billId: id, periodKey, amount: was, paidDate, createdAt: paidDate }) as BillPayment),
    now,
  );
const BILLS = [
  bill("phone", 60, {}, [["2026-11", 60, new Date(2026, 10, 5)], ["2026-12", 62.3, new Date(2026, 11, 5)]]),
  bill("insurance", 420, { frequency: "yearly", dueDay: 15, dueMonth: 11, anchorDate: new Date(2026, 0, 1) }),
  // Paid in December, then switched off; and one switched off with nothing paid.
  bill("gym", 25, { isActive: false }, [["2026-12", 25, new Date(2026, 11, 5)]]),
  bill("old", 70, { isActive: false }),
];

const fixed = (now: Date, records = RECORDS) => renderHook(() => useFixedMonth(records, now)).result.current;

beforeEach(() => {
  page.incomes = INCOMES;
  page.bills = [];
  page.said = {};
});

describe("this month's fixed income and bills", () => {
  it("December: what came and was paid at what it came to, the rest as expected", () => {
    page.bills = BILLS.map((b) => b(DECEMBER));
    // In: 290,50 + 200 came, 1.500 + 800 still expected. Out: 62,30 + 25 paid, 420 still owed.
    expect(290.5 + 200 + 1500 + 800).toBe(2790.5);
    expect(62.3 + 25 + 420).toBeCloseTo(507.3, 10);
    expect(fixed(DECEMBER)).toEqual({ income: 2790.5, bills: 507.3 });
  });

  it("the next morning it is January's: its own money, the part paid in December too", () => {
    page.bills = BILLS.map((b) => b(JANUARY));
    // In: 1.500 + 300 + 210. Out: the phone, 60.
    expect(fixed(JANUARY)).toEqual({ income: 2010, bills: 60 });
  });

  it("one that is not coming this time is not counted", () => {
    page.said = { "income:bonus:2026-12-20": { state: "skipped" } };
    // 2.790,50 − 800.
    expect(fixed(DECEMBER).income).toBe(1990.5);
  });

  it("zero for a side with nothing on its page, or not here yet", () => {
    page.incomes = [];
    page.bills = undefined;
    page.said = null;
    expect(fixed(DECEMBER)).toEqual({ income: 0, bills: 0 });
  });
});
