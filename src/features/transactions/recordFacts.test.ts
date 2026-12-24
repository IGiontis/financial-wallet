import { describe, expect, it } from "vitest";
import type { Transaction } from "../../shared/types/IndexTypes";
import { repaymentParts, yearWithName } from "./recordFacts";

const tx = (id: string, amount: number, date: Date, extra: Partial<Transaction> = {}) =>
  ({ id, userId: "u", type: "expense", categoryId: "car", amount, description: "BP", date, createdAt: date, updatedAt: date, ...extra }) as Transaction;

describe("yearWithName", () => {
  const read = tx("a", 49.94, new Date(2026, 11, 24));
  const mine = [read, tx("b", 60.1, new Date(2026, 0, 1), { description: " bp " }), tx("c", 20.2, new Date(2026, 11, 31, 23, 59), { fromGoalId: "g", fromGoalAmount: 20.2 })];
  // None of these is a purchase at BP in 2026.
  const others = [
    tx("last-year", 1000, new Date(2025, 11, 31, 23, 59)),
    tx("next-year", 1000, new Date(2027, 0, 1)),
    tx("shell", 1000, new Date(2026, 5, 1), { description: "Shell" }),
    tx("refund", 1000, new Date(2026, 5, 1), { type: "income" }),
    tx("goal", 1000, new Date(2026, 5, 1), { isGoalTransaction: true, contributionType: "deposit" }),
    tx("transfer", 1000, new Date(2026, 5, 1), { transferId: "t" }),
    tx("loan", 1000, new Date(2026, 5, 1), { debtId: "d", debtPart: "principal" }),
    tx("interest", 1000, new Date(2026, 5, 1), { debtId: "d", debtPart: "interest" }),
    tx("closing", 1000, new Date(2026, 5, 1), { businessEntryId: "e" }),
  ];

  it("three times, 130,24: the year's first and last day in, everything that is not that shop out", () => {
    // By hand: 49,94 + 60,10 + 20,20 = 130,24.
    expect(yearWithName(read, [...others, ...mine])).toEqual({ year: 2026, count: 3, total: 130.24 });
  });

  it("is the record's own year, not today's", () => {
    const old = tx("old", 1.1, new Date(2025, 0, 1));
    // 1,10 + 1.000 = 1.001,10
    expect(yearWithName(old, [...others, ...mine, old])).toEqual({ year: 2025, count: 2, total: 1001.1 });
  });

  it("says nothing for the only one, or for a name the app wrote", () => {
    expect(yearWithName(read, [read, ...others])).toBeUndefined();
    for (const id of ["goal", "transfer", "loan", "interest", "closing"]) {
      const it = others.find((o) => o.id === id)!;
      expect(yearWithName(it, [it, { ...it, id: "twin" }]), id).toBeUndefined();
    }
  });
});

describe("repaymentParts", () => {
  const at = new Date(2026, 11, 10);
  const principal = tx("p", 231.4, at, { debtId: "d", debtPaymentId: "pay", debtPart: "principal" });
  const interest = tx("i", 18.6, at, { debtId: "d", debtPaymentId: "pay", debtPart: "interest" });
  const stranger = tx("x", 5, at, { debtId: "d", debtPaymentId: "pay-2", debtPart: "interest" });

  it("each half names the other, and both the same whole: 231,40 + 18,60 = 250", () => {
    const all = [stranger, principal, interest];
    expect(repaymentParts(principal, all)).toEqual({ other: { part: "interest", amount: 18.6 }, whole: 250 });
    expect(repaymentParts(interest, all)).toEqual({ other: { part: "principal", amount: 231.4 }, whole: 250 });
  });

  it("the whole is to the cent: 10,10 + 20,20 = 30,30, not 30,299999…", () => {
    expect(repaymentParts({ ...principal, amount: 10.1 }, [{ ...interest, amount: 20.2 }])?.whole).toBe(30.3);
  });

  it("nothing for a repayment with no interest, or a record of no repayment", () => {
    expect(repaymentParts(principal, [principal, stranger])).toBeUndefined();
    expect(repaymentParts(tx("loan", 500, at, { debtId: "d", debtPart: "loan" }), [interest])).toBeUndefined();
    expect(repaymentParts(tx("plain", 5, at), [interest])).toBeUndefined();
  });
});
