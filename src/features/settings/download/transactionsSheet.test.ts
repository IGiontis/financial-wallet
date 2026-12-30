import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { computeFilterTotals } from "../../transactions/filterTotals";
import type { MoneyAccount } from "../../accounts/accountsUtils";
import { DEBT_CATEGORY_ID, TRANSFER_CATEGORY_ID } from "../../../shared/utils/categories";
import { transactionsSheet } from "./transactionsSheet";

const t = ((key: string) => key) as unknown as TFunction;
const accounts = [{ id: "alpha", name: "Alpha", kind: "bank" }, { id: "cash", name: "Μετρητά", kind: "cash" }] as MoneyAccount[];
const categories = [{ id: "c1", name: "Groceries", type: "expense" }, { id: "c2", name: "Μουσική", type: "expense" }, { id: "c3", name: "Salary", type: "income" }] as Category[];

let n = 0;
const tx = (over: Partial<Transaction>): Transaction => {
  const day = over.date ?? new Date(2026, 11, 1);
  return { id: `t${++n}`, userId: "u", amount: 10, type: "expense", categoryId: "c1", date: day, description: "Σκλαβενίτης", createdAt: day, updatedAt: day, ...over };
};

const records = [
  tx({ amount: 12.5, notes: "γάλα", accountId: "cash" }),
  tx({ amount: 1200, type: "income", categoryId: "c3", description: "Μισθός", date: new Date(2026, 11, 3) }),
  tx({ amount: 0.1, categoryId: "c2", description: "Spotify", accountId: "gone", date: new Date(2026, 11, 2) }),
  // A transfer: two records, one row.
  tx({ id: "o", amount: 50, categoryId: TRANSFER_CATEGORY_ID, description: "Alpha → Μετρητά", transferId: "x", transferPart: "out", accountId: "alpha" }),
  tx({ id: "i", amount: 50, type: "income", categoryId: TRANSFER_CATEGORY_ID, description: "Alpha → Μετρητά", transferId: "x", transferPart: "in", accountId: "cash" }),
  // Money lent, and money into a goal: neither is spending.
  tx({ amount: 100, categoryId: DEBT_CATEGORY_ID, description: "Νίκος", debtId: "d", debtPart: "loan" }),
  tx({ amount: 200, description: "", goalName: "Ταξίδι", isGoalTransaction: true, contributionType: "deposit", goalId: "g" }),
  // Paid 180, of which a goal gave 150: the goal's own half is not a row.
  tx({ id: "e", amount: 180, description: "Ξενοδοχείο", fromGoalId: "g", fromGoalAmount: 150 }),
  tx({ amount: 150, type: "income", description: "Ταξίδι", isGoalTransaction: true, contributionType: "withdrawal", goalId: "g", paidExpenseId: "e" }),
  // Money back out of an investment is income.
  tx({ amount: 75, type: "income", description: "ETF", isInvestmentTransaction: true, contributionType: "withdrawal", goalId: "f" }),
];

const build = () => transactionsSheet(records, { categories, accounts, currency: "EUR", t });
const row = (name: string) => build().rows.find((r) => r[1] === name)!;
const KIND = 3;
const AMOUNT = 4;

describe("transactionsSheet", () => {
  it("lists what the Transactions page lists, newest first, each thing once", () => {
    const { rows, columns } = build();
    expect(rows).toHaveLength(8);
    expect(rows.slice(0, 2).map((r) => r[1])).toEqual(["Μισθός", "Spotify"]);
    expect(rows.every((r) => r.length === columns.length)).toBe(true);
    expect(columns[AMOUNT].title).toBe("common.amount (EUR)");
  });

  it("adds up, by kind, to the app's own income and expenses", () => {
    const sum = (kind: string) => build().rows.filter((r) => r[KIND] === kind).reduce((s, r) => s + (r[AMOUNT] as number), 0);
    const totals = computeFilterTotals(records);
    // By hand: 1200 + 75 in; 12.50 + 0.10 + 180 out.
    expect(totals.earned).toBeCloseTo(1275, 2);
    expect(totals.spent).toBeCloseTo(192.6, 2);
    expect(sum("transactions.income")).toBeCloseTo(totals.earned, 2);
    expect(-sum("transactions.expense")).toBeCloseTo(totals.spent, 2);
    // −50 moved, −100 lent, −200 put aside.
    expect(sum("settings.download.moved")).toBeCloseTo(-350, 2);
    // What goals paid of it, as the page says it too.
    expect(build().rows.reduce((s, r) => s + ((r[6] as number) ?? 0), 0)).toBeCloseTo(totals.fromGoals, 2);
  });

  it("names the category, the card and the note as the app does", () => {
    expect(row("Σκλαβενίτης")).toEqual([new Date(2026, 11, 1), "Σκλαβενίτης", "categories.groceries", "transactions.expense", -12.5, "Μετρητά", undefined, "γάλα"]);
    // The user's own category as typed; a deleted card said so.
    expect([row("Spotify")[2], row("Spotify")[5]]).toEqual(["Μουσική", "accounts.deletedCard"]);
    // No card named: the main one. A goal's record with no name of its own: the goal's.
    expect(row("Μισθός")[5]).toBe("Alpha");
    expect(row("Ταξίδι")[2]).toBe("categories.goal");
    expect(row("ETF")[2]).toBe("categories.investments");
  });

  it("is only the heading with no transactions", () => {
    expect(transactionsSheet([], { categories, accounts, currency: "EUR", t }).rows).toEqual([]);
  });
});
