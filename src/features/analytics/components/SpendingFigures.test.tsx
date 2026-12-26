import { describe, it, expect, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { SpendingPayments } from "./SpendingFigures";

// September 2026, worked by hand:
//   400 · 60 · 40 · 50 · 30 · 12 · 8 = 600; in order 8 12 30 40 50 60 400, the middle one 40. August: 480.

const money = (n: number) => `€${n.toFixed(2)}`;
const FROM = new Date(2026, 8, 1);
const TO = new Date(2026, 8, 30);
const tx = (description: string, amount: number, month: number, day: number, over: Partial<Transaction> = {}) => {
  const date = new Date(2026, month - 1, day);
  return { id: `${description}-${month}-${day}`, userId: "u", type: "expense", amount, categoryId: "x", description, date, createdAt: date, updatedAt: date, ...over } as Transaction;
};
const SPENT = [tx("Rent", 400, 9, 2), tx("Market", 60, 9, 5), tx("Market", 40, 9, 12), tx("Fuel", 50, 9, 12), tx("Doctor", 30, 9, 18), tx("Cinema", 12, 9, 20), tx("Vet", 8, 9, 20)];
const MOVED = [tx("Pay", 1700, 9, 1, { type: "income" }), tx("Trip", 300, 9, 3, { type: "investment", isGoalTransaction: true, contributionType: "deposit" }), tx("To savings", 500, 9, 4, { transferId: "m", transferPart: "out" })];
const AUGUST = [tx("Rent", 400, 8, 5), tx("Market", 80, 8, 20)];

const show = (props: Partial<Parameters<typeof SpendingPayments>[0]> = {}) => {
  const transactions = [...SPENT, ...MOVED];
  return render(<SpendingPayments transactions={transactions} allTransactions={[...transactions, ...AUGUST]} from={FROM} now={TO} formatCurrency={money} {...props} />);
};
const figure = (label: string) => [...screen.getByText(label).nextElementSibling!.children].map((el) => el.textContent);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the payments", () => {
  it("the largest, the middle one, and against the stretch before", () => {
    show();
    expect(figure("Largest")).toEqual(["€400.00", "Rent · 2 Sep"]);
    expect(figure("Typical")).toEqual(["€40.00", "median payment"]);
    expect(figure("Compared to before")).toEqual(["+25%", "€120.00 more"]);
    expect(screen.getByText("+25%").closest("[class*=bad]")).not.toBeNull();
  });

  it("less than before is good news", () => {
    show({ transactions: [SPENT[0]] });
    // 400 against 480.
    expect(figure("Compared to before")).toEqual(["−17%", "€80.00 less"]);
    expect(screen.getByText("−17%").closest("[class*=good]")).not.toBeNull();
  });

  it("nothing before it, or no beginning: no comparison", () => {
    const { unmount } = show({ allTransactions: SPENT });
    expect(figure("Compared to before")).toEqual(["—", "no earlier data"]);
    unmount();
    show({ from: null });
    expect(figure("Compared to before")).toEqual(["—", "no earlier data"]);
  });

  it("a payment with no name says its day alone", () => {
    show({ transactions: [tx("", 90, 9, 7)] });
    expect(figure("Largest")).toEqual(["€90.00", "7 Sep"]);
  });

  it("money that only moved is not spending", () => {
    show({ transactions: MOVED });
    expect(screen.queryByText("Largest")).toBeNull();
    expect(screen.getByText("Not enough data for this chart yet")).toBeInTheDocument();
  });
});
