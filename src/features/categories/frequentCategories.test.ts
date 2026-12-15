import { describe, it, expect } from "vitest";
import { FREQUENT, frequentCategoryIds } from "./frequentCategories";
import type { Transaction } from "../../shared/types/IndexTypes";

// R46 (owner, 2026-12-08): the last 3 months, used at least twice, 6 at most.
// Every expected list below is counted by hand from the records in the test.

const NOW = new Date(2026, 11, 8, 12); // 8 December 2026, noon

let n = 0;
const tx = (categoryId: string, date: Date, extra: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", amount: 5, categoryId, description: "", date, createdAt: date, updatedAt: date, ...extra }) as Transaction;
const day = (month: number, date: number) => new Date(2026, month, date);

describe("frequentCategoryIds", () => {
  // R67: `now` may be the app's one reading of the day (`useToday`), taken at
  // its first look — 09:00 here. A record written at 23:00 the same day counts.
  it("counts a record written later today than the day's reading", () => {
    const reading = new Date(2026, 11, 8, 9);
    const list = [tx("late", day(11, 1)), tx("late", new Date(2026, 11, 8, 23))];
    expect(frequentCategoryIds(list, "expense", reading)).toEqual(["late"]);
    // A second way: the 1 December one alone is once, not enough.
    expect(frequentCategoryIds(list.slice(0, 1), "expense", reading)).toEqual([]);
    // Tomorrow's is still out.
    expect(frequentCategoryIds([list[0], tx("late", new Date(2026, 11, 9, 0, 0, 1))], "expense", reading)).toEqual([]);
  });

  it("the owner's numbers", () => {
    expect(FREQUENT).toEqual({ months: 3, min: 2, max: 6 });
  });

  it("most used first; once is not enough", () => {
    // shop ×3, coffee ×2, fuel ×1 → shop, coffee (fuel used once).
    const list = [tx("shop", day(11, 1)), tx("coffee", day(11, 2)), tx("shop", day(11, 3)), tx("fuel", day(11, 4)), tx("coffee", day(10, 20)), tx("shop", day(10, 21))];
    expect(frequentCategoryIds(list, "expense", NOW)).toEqual(["shop", "coffee"]);
  });

  it("only the last 3 months count: 8 Sep is in, 7 Sep is out, a future day is out", () => {
    // old: 7 Sep (out) + 1 Dec → counts once → not listed. edge: 8 Sep + 5 Dec → twice → listed.
    // later: 20 and 21 Dec, after today → out.
    const list = [tx("old", day(8, 7)), tx("old", day(11, 1)), tx("edge", day(8, 8)), tx("edge", day(11, 5)), tx("later", day(11, 20)), tx("later", day(11, 21))];
    expect(frequentCategoryIds(list, "expense", NOW)).toEqual(["edge"]);
  });

  it("a tie goes to the one used last", () => {
    // a ×2 (last 1 Dec), b ×2 (last 6 Dec) → b, a.
    const list = [tx("a", day(10, 1)), tx("a", day(11, 1)), tx("b", day(10, 2)), tx("b", day(11, 6))];
    expect(frequentCategoryIds(list, "expense", NOW)).toEqual(["b", "a"]);
  });

  it("six at most", () => {
    // c1 ×9, c2 ×8 … c8 ×2: eight qualify, the six most used are listed.
    const list = Array.from({ length: 8 }, (_, i) => Array.from({ length: 9 - i }, () => tx(`c${i + 1}`, day(11, 1)))).flat();
    expect(frequentCategoryIds(list, "expense", NOW)).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
  });

  it("expenses and incomes apart", () => {
    const list = [tx("pay", day(11, 1), { type: "income" }), tx("pay", day(11, 2), { type: "income" }), tx("shop", day(11, 1)), tx("shop", day(11, 2))];
    expect(frequentCategoryIds(list, "income", NOW)).toEqual(["pay"]);
    expect(frequentCategoryIds(list, "expense", NOW)).toEqual(["shop"]);
  });

  it("only what was picked by hand: a bill paid, an income that came, a debt, a closing, a goal and a transfer do not count", () => {
    const linked: Partial<Transaction>[] = [{ billId: "b" }, { incomeId: "i" }, { debtId: "d" }, { businessEntryId: "e" }, { goalId: "g" }, { isGoalTransaction: true }, { isInvestmentTransaction: true }, { transferId: "x" }];
    // Each kind twice in «rent» → still nothing; «shop» twice by hand → listed.
    const list = [...linked.flatMap((extra) => [tx("rent", day(11, 1), extra), tx("rent", day(11, 2), extra)]), tx("shop", day(11, 1)), tx("shop", day(11, 2))];
    expect(frequentCategoryIds(list, "expense", NOW)).toEqual(["shop"]);
  });

  it("no records — a new account — no frequent ones", () => {
    expect(frequentCategoryIds([], "expense", NOW)).toEqual([]);
  });
});
