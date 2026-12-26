import { describe, expect, it } from "vitest";
import { billPaidRecords } from "./billPaid";

// A paid period and its expense name each other's figures: one amount, one day.
describe("a bill's payment and its expense", () => {
  it("the payment points at the expense, the expense at the bill, with the same amount and day", () => {
    const paidDate = new Date(2026, 11, 24);
    const { payment, expense } = billPaidRecords({ id: "b", name: "Power", categoryId: "home" }, { periodKey: "2026-12", amount: 240.1, paidDate, accountId: "eb" }, "t1");
    expect(payment).toMatchObject({ billId: "b", periodKey: "2026-12", amount: 240.1, paidDate, transactionId: "t1" });
    expect(expense).toMatchObject({ billId: "b", type: "expense", categoryId: "home", description: "Power", amount: 240.1, date: paidDate, accountId: "eb" });
  });
});
