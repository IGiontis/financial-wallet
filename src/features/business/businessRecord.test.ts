import { describe, it, expect } from "vitest";
import { detectSalary } from "../incomes/detectSalary";
import { salarySuggestion } from "../incomes/incomesUtils";
import type { TFunction } from "i18next";
import el from "../../i18n/locales/el.json";
import en from "../../i18n/locales/en.json";
import { BUSINESS_CATEGORY_ID, VIRTUAL_CATEGORIES, categoryLabel, findCategory } from "../../shared/utils/categories";
import { isEarning, isSpending } from "../../shared/utils/moneyModel";
import { carriesPayee } from "../names/payeeNames";
import { monthlyFlows, spendingWaterfall } from "../analytics/analyticsUtils";
import { calculateMetrics, calculateMoneyLeft, filterTransactions } from "../overview/overviewUtils";
import { spendingByCategory } from "../overview/overviewTabs";
import { buildLedger } from "../transactions/ledger";
import { computeFilterTotals } from "../transactions/filterTotals";
import { buildStatement, monthRange } from "../statement/statementUtils";
import { expectedByAccount, projectedTotal, readCheckIns, type MoneyAccount } from "../accounts/accountsUtils";
import { round2 } from "../../shared/utils/rounding";
import { closingFigures, monthSummary, personalRecord } from "./businessSummary";
import type { BusinessEntryInput, Category, Transaction } from "../../shared/types/IndexTypes";

// A closing's record in the owner's own money, as every other screen sees it: filed under «Δουλειά» — not a category of the
// owner's, and no category document — counted ONCE, as an income (a profit) or as spending (a loss), and never as a payee.
// Each figure reconciled by hand.

const t = (dict: Record<string, unknown>) =>
  ((key: string) => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dict) ?? key) as unknown as TFunction;

const userCategories: Category[] = [
  { id: "cat-salary", name: "Salary", type: "income", isDefault: true, userId: null, createdAt: new Date(), updatedAt: new Date() } as Category,
  // The owner's own category that happens to carry the same word: never confused with the reserved one.
  { id: "cat-own-business", name: "Δουλειά", type: "expense", isDefault: false, userId: "u1", createdAt: new Date(), updatedAt: new Date() } as Category,
];

let n = 0;
const asRecord = (closing: BusinessEntryInput): Transaction | null => {
  const data = personalRecord(closing, (type) => `${type === "income" ? "Κέρδος" : "Ζημιά"} · Φαρμακείο`);
  return data ? ({ ...data, id: `t${++n}`, userId: "u1", businessEntryId: `b${n}`, createdAt: closing.date, updatedAt: closing.date } as Transaction) : null;
};
const day = (d: number, incomes: number[], expenses: number[]): BusinessEntryInput => ({
  businessId: "biz-ph",
  date: new Date(2026, 10, d, 21),
  incomes: incomes.map((amount, i) => ({ lineId: `in${i}`, amount })),
  expenses: expenses.map((amount, i) => ({ lineId: `out${i}`, amount })),
  accountId: "acc-main",
});

describe("the record's category", () => {
  it("is «Δουλειά» / «Business» with a shop, from no document of the owner's", () => {
    const record = asRecord(day(2, [800], [540]))!;
    expect(record.categoryId).toBe(BUSINESS_CATEGORY_ID);
    const category = findCategory(userCategories, record.categoryId)!;
    expect(category).toEqual(VIRTUAL_CATEGORIES[BUSINESS_CATEGORY_ID]);
    expect(category.icon).toBe("🏪");
    expect(categoryLabel(category.name, t(el))).toBe("Δουλειά");
    expect(categoryLabel(category.name, t(en))).toBe("Business");
    // Not among the owner's categories; one of theirs called «Δουλειά» stays theirs.
    expect(userCategories.some((c) => c.id === BUSINESS_CATEGORY_ID)).toBe(false);
    expect(findCategory(userCategories, "cat-own-business")!.id).toBe("cat-own-business");
  });

  it("is never a payee, and counts once: a profit as an income, a loss as spending", () => {
    const profit = asRecord(day(2, [800], [540]))!;
    const loss = asRecord(day(3, [120], [380]))!;
    expect([carriesPayee(profit), carriesPayee(loss)]).toEqual([false, false]);
    expect([isEarning(profit), isSpending(profit)]).toEqual([true, false]);
    expect([isEarning(loss), isSpending(loss)]).toEqual([false, true]);
  });
});

describe("the month in Statistics, with the business's records in it", () => {
  it("counts each record once, under «Δουλειά» — reconciled by hand", () => {
    const closings = [day(2, [520, 280], [350, 60, 130]), day(3, [640.5], [210.25]), day(4, [120], [380]), day(5, [50], [50])];
    const records = closings.map(asRecord).filter((r): r is Transaction => r !== null);
    // 800 − 540 = +260; 640,50 − 210,25 = +430,25; 120 − 380 = −260; 50 − 50 = 0 (no record).
    expect(records.map((r) => [r.type, r.amount])).toEqual([
      ["income", 260],
      ["income", 430.25],
      ["expense", 260],
    ]);
    const salary = { id: "s", userId: "u1", type: "income", amount: 1720, categoryId: "cat-salary", date: new Date(2026, 10, 30), description: "Μισθός", createdAt: new Date(), updatedAt: new Date() } as Transaction;
    const nov = monthlyFlows([...records, salary], new Date(2026, 10, 1), new Date(2026, 10, 30)).find((m) => m.key === "2026-11")!;
    // Income: 1.720 + 260 + 430,25 = 2.410,25. Spending: the one loss, 260.
    expect(nov.income).toBe(2410.25);
    expect(nov.expenses).toBe(260);
    // A second way: the month's net is the salary plus the closings' profit, 1.720 + (260 + 430,25 − 260 + 0).
    const profit = closings.reduce((s, c) => s + Math.round(closingFigures(c).profit * 100), 0) / 100;
    expect(profit).toBe(430.25);
    expect(nov.net).toBe(1720 + profit);
    // «Πού πήγε ο μήνας»: the profits inside the income, one bar «Δουλειά» of the loss, and nothing under the owner's own category.
    expect(spendingWaterfall([...records, salary]).map((step) => [step.id, step.amount])).toEqual([
      ["income", 2410.25],
      [BUSINESS_CATEGORY_ID, -260],
      ["leftover", 2150.25],
    ]);
  });
});

describe("November on every page that counts money, with the business's records in it", () => {
  const closingAt = (date: Date, incomes: number[], expenses: number[], accountId: string): BusinessEntryInput => ({ ...day(1, incomes, expenses), date, accountId });
  const closings = [
    closingAt(new Date(2026, 9, 31, 23, 59), [100], [], "bank"), // October's: +100
    closingAt(new Date(2026, 10, 2, 21), [520, 280], [540], "bank"), // +260
    closingAt(new Date(2026, 10, 2, 22), [90], [150.55], "wallet"), // a second one that day: −60,55
    closingAt(new Date(2026, 10, 5), [50], [50], "bank"), // 0: no record
    closingAt(new Date(2026, 10, 30, 23, 59), [0.1, 0.2], [0.05], "bank"), // +0,25
    closingAt(new Date(2026, 11, 1), [30], [500], "bank"), // December's: −470
  ];
  const own = (id: string, type: "income" | "expense", amount: number, d: number, categoryId: string) =>
    ({ id, userId: "u1", type, amount, categoryId, accountId: "bank", date: new Date(2026, 10, d), description: id, createdAt: new Date(2026, 10, d), updatedAt: new Date(2026, 10, d) }) as Transaction;
  const business = closings.map(asRecord).filter((r): r is Transaction => r !== null);
  const all = [...business, own("Salary", "income", 1000, 10, "cat-salary"), own("Bakery", "expense", 12.3, 3, "food")];
  const { from, to } = monthRange(2026, 10);
  const inNovember = (rows: Transaction[]) => filterTransactions(rows, { start: from, end: to });
  const now = new Date(2026, 11, 2);
  // In: 1.000 + 260 + 0,25 = 1.260,25. Out: 60,55 + 12,30 = 72,85. Net 1.187,40, of which the business 260 − 60,55 + 0,25 = 199,70.

  it("Overview, Transactions, the ledger, the statement and Statistics say the same in, out and net", () => {
    const month = inNovember(all);
    const overview = calculateMetrics(month);
    const totals = computeFilterTotals(month);
    const ledger = buildLedger(all, { from, to, now });
    const statement = buildStatement(all, from, to, (id) => ({ label: id, icon: "" }));
    const flow = monthlyFlows(all, from, to)[0];
    expect([overview.totalIncome, overview.totalExpenses, overview.netIncome].map(round2)).toEqual([1260.25, 72.85, 1187.4]);
    expect([totals.earned, totals.spent, totals.net].map(round2)).toEqual([1260.25, 72.85, 1187.4]);
    expect([ledger.in, ledger.out, ledger.net]).toEqual([1260.25, 72.85, 1187.4]);
    expect([statement.income, statement.expenses, statement.net]).toEqual([1260.25, 72.85, 1187.4]);
    expect([flow.income, flow.expenses, flow.net].map(round2)).toEqual([1260.25, 72.85, 1187.4]);
    expect(round2(calculateMoneyLeft(month))).toBe(1187.4);
  });

  it("the business's part of it is the profit its own page shows", () => {
    expect(monthSummary(closings, from).profit).toBe(199.7);
    const mine = computeFilterTotals(inNovember(business));
    expect(round2(mine.net)).toBe(199.7);
    const statement = buildStatement(all, from, to, (id) => ({ label: id, icon: "" }));
    const line = (lines: typeof statement.incomeLines) => lines.filter((l) => l.categoryId === BUSINESS_CATEGORY_ID).map((l) => [l.amount, l.count]);
    expect([line(statement.incomeLines), line(statement.expenseLines)]).toEqual([[[260.25, 2]], [[60.55, 1]]]);
    // «Where the money went»: the loss alone, never a turnover's expense.
    expect(spendingByCategory(inNovember(all))).toEqual({ total: 72.85, parts: [{ categoryId: BUSINESS_CATEGORY_ID, amount: 60.55 }, { categoryId: "food", amount: 12.3 }] });
  });

  it("each card moves by its own closings' profits and losses, from its last reading on", () => {
    const cards: MoneyAccount[] = [{ id: "bank", name: "Bank", kind: "bank", main: true }, { id: "wallet", name: "Wallet", kind: "cash" }];
    const [reading] = readCheckIns([{ id: "r", at: new Date(2026, 10, 1, 8).toISOString(), amounts: { bank: 500, wallet: 100 } }], cards, all);
    // Bank: 500 + 260 + 0,25 − 470 + 1.000 − 12,30 = 1.277,95 (October's 100 is in the 500). Wallet: 100 − 60,55 = 39,45.
    expect(expectedByAccount(cards, reading, all)).toEqual({ bank: 1277.95, wallet: 39.45 });
    // A second way: both readings, November's net, December's loss: 600 + 1.187,40 − 470.
    expect(projectedTotal(reading, all)).toBe(1317.4);
  });
});

describe("a shop's profits are no salary", () => {
  const profits = [[9, 5, 500, 200], [9, 12, 700, 280], [10, 3, 400, 150], [10, 20, 800, 360]].map(([m, d, inn, out]) => asRecord({ ...day(d, [inn], [out]), date: new Date(2026, m, d) })!);
  const now = new Date(2026, 11, 10);

  it("never offered as one", () => {
    expect(salarySuggestion(profits, now)).toBeUndefined();
    expect(detectSalary(profits, now)).toBeUndefined();
  });

  it("nor what is kept of them when the closings are cleared, tied to no closing", () => {
    const kept = profits.map((tx) => ({ ...tx, businessEntryId: undefined, businessId: undefined }));
    expect(salarySuggestion(kept, now)).toBeUndefined();
    expect(detectSalary(kept, now)).toBeUndefined();
  });

  it("nor do they hide or change a real one", () => {
    const pay = [9, 10].map((m) => ({ ...profits[0], id: `p${m}`, businessEntryId: undefined, businessId: undefined, categoryId: "pay", amount: 300, date: new Date(2026, m, 27) }));
    // A profit of the same 300, in September: the salary still starts in October.
    const alike = { ...profits[0], id: "alike", amount: 300, date: new Date(2026, 8, 3) };
    expect(salarySuggestion([alike, ...profits, ...pay], now)).toMatchObject({ pattern: { amount: 300, dayOfMonth: 27, occurrences: 2 }, since: "2026-10" });
  });
});
