import { beforeAll, describe, expect, it } from "vitest";
import i18n from "../../../i18n";
import type { Category, User } from "../../../shared/types/IndexTypes";
import type { AccountData } from "./accountData";
import { accountSheets } from "./accountSheets";
import type { Cell } from "./xlsx";

// The account as a workbook: a sheet for each thing, in words, its figures reconciled against the records by hand.

const NOW = new Date(2026, 11, 30);
const at = (month: number, day: number) => new Date(2026, month - 1, day);
const own = { userId: "u", createdAt: at(1, 1), updatedAt: at(1, 1) };

const categories = [
  { ...own, id: "home", name: "Housing", type: "expense" },
  { ...own, id: "music", name: "Μουσική", type: "expense" },
] as Category[];

const data = {
  profile: {
    ...own,
    id: "u",
    email: "someone@example.com",
    firstName: "Some",
    lastName: "One",
    currency: "EUR",
    savedPayees: ["ΔΕΗ", "ΑΒ"],
    workspace: {
      "money-accounts": [{ id: "alpha", name: "Alpha", kind: "bank" }, { id: "cash", name: "Wallet", kind: "cash" }],
      "balance-check-ins": [
        { id: "c1", at: at(11, 1).toISOString(), amounts: { alpha: 900 } },
        { id: "c2", at: at(12, 1).toISOString(), amounts: { alpha: 1000.5, gone: 20 } },
      ],
      incomes: [
        { id: "i1", name: "Salary", kind: "salary", amount: 1720, frequency: "monthly", day: 30, start: "2026-01", accountId: "alpha" },
        { id: "i2", name: "Old rent", kind: "rent", amount: 300, frequency: "monthly", day: 5, start: "2025-01", active: false },
      ],
      "planner-lines": [{ id: "l1", label: "", amount: 250, kind: "expense", categoryIds: ["home", "music"] }],
      "planner-oneoffs": [{ id: "o1", label: "Tax refund", amount: 120, date: "2027-03-01" }],
      businesses: [{ id: "b1", name: "Shop", incomeLines: [{ id: "till", name: "Till" }], expenseLines: [{ id: "stock", name: "Stock", removed: true }] }],
    },
  } as unknown as User,
  transactions: [{ ...own, id: "t1", amount: 12.5, type: "expense", categoryId: "music", date: at(12, 3), description: "Spotify", accountId: "alpha" }],
  categories,
  bills: [
    { ...own, id: "water", name: "Water", amount: 40, categoryId: "home", frequency: "monthly", intervalCount: 2, isActive: true, anchorDate: at(1, 1) },
    { ...own, id: "gym", name: "Gym", amount: 30, categoryId: "deleted-one", frequency: "monthly", isActive: false },
  ],
  billPayments: [
    { ...own, id: "p1", billId: "gym", periodKey: "2026-10", amount: 30, paidDate: at(10, 4) },
    { ...own, id: "p2", billId: "gym", periodKey: "2026-11", amount: 55, paidDate: at(11, 4), covers: ["p3"] },
    { ...own, id: "p3", billId: "gym", periodKey: "2026-12", amount: 0, paidDate: at(11, 4), coveredBy: "p2" },
    { ...own, id: "p4", billId: "no-more", periodKey: "2026-09", amount: 5, paidDate: at(9, 4) },
  ],
  investmentGoals: [
    { ...own, id: "g1", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, deadline: new Date(2027, 6, 10), isActive: true, isCompleted: false },
    { ...own, id: "g2", name: "ETF", goalType: "open_ended", isActive: false, isCompleted: false },
  ],
  investmentContributions: [
    { ...own, id: "m1", goalId: "g1", amount: 500, contributionType: "deposit", date: at(10, 1), accountId: "alpha" },
    { ...own, id: "m2", goalId: "g1", amount: 120.4, contributionType: "withdrawal", date: at(11, 1), accountId: "cash" },
    { ...own, id: "m3", goalId: "g2", amount: 75, contributionType: "deposit", date: at(12, 1) },
  ],
  debts: [
    { ...own, id: "d1", person: "Νίκος", direction: "owed_to_me", label: "Rent", amount: 300, date: at(5, 1), dueDate: at(12, 31) },
    { ...own, id: "d2", person: "Alpha Bank", direction: "owed_by_me", amount: 1000, date: at(6, 1) },
  ],
  debtPayments: [
    { ...own, id: "r1", debtId: "d1", amount: 100, date: at(7, 1), accountId: "cash" },
    { ...own, id: "r2", debtId: "d2", amount: 250.25, date: at(8, 1), accountId: "alpha", notes: "first" },
    { ...own, id: "r3", debtId: "d2", amount: 249.75, date: at(9, 1), accountId: "alpha" },
  ],
  businessEntries: [
    { ...own, id: "e1", businessId: "b1", date: at(12, 10), incomes: [{ lineId: "till", amount: 200 }], expenses: [{ lineId: "stock", amount: 60.5 }, { name: "Coffee", amount: 4.5, note: "for two" }], accountId: "cash", notes: "rain" },
  ],
} as unknown as AccountData;

const words = () => ({ categories, currency: "EUR", t: i18n.t, lang: "en", now: NOW });
const sheets = (over: Partial<AccountData> = {}) => accountSheets({ ...data, ...over }, words());
const sheet = (name: string) => sheets().find((s) => s.name === name)!;
/** A column of a sheet, by the beginning of its title. */
const column = (name: string, title: string) => {
  const s = sheet(name);
  const i = s.columns.findIndex((c) => c.title.startsWith(title));
  expect(i, `${name}: ${title}`).toBeGreaterThanOrEqual(0);
  return s.rows.map((row) => row[i]);
};
const sum = (cells: Cell[]) => cells.reduce<number>((total, cell) => total + ((cell as number) ?? 0), 0);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the account as a workbook", () => {
  it("has a sheet for each thing, each with its own name and rows as wide as its heading", () => {
    const all = sheets();
    expect(all.map((s) => s.name)).toEqual([
      "Transactions", "Bills", "Bill payments", "Goals & investments", "Goal moves", "Debts & loans", "Debt payments",
      "Banks & cash", "Income", "Planner", "Business", "Categories", "Payees", "My details",
    ]);
    // Excel's own limits: 31 characters, no name twice, in both languages.
    for (const s of all) for (const row of s.rows) expect(row.length, s.name).toBe(s.columns.length);
    for (const lang of ["en", "el"]) {
      const names = accountSheets(data, { ...words(), t: i18n.getFixedT(lang), lang }).map((s) => s.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) expect(name.length).toBeLessThanOrEqual(31);
    }
  });

  it("shows no id anywhere", () => {
    const ids = new Set(Object.values(data).flatMap((list) => (Array.isArray(list) ? list.map((row: { id: string }) => row.id) : [])).concat("alpha", "cash", "gone", "till", "stock", "b1", "i1", "l1"));
    for (const s of sheets()) for (const row of s.rows) for (const cell of row) expect(ids.has(cell as string), `${s.name}: ${String(cell)}`).toBe(false);
  });

  it("bills: what each asks and how often; what was paid adds up, a month closed by another with no money of its own", () => {
    expect(sheet("Bills").rows).toEqual([
      ["Water", "Housing", 40, expect.stringContaining("2"), "Active", undefined],
      ["Gym", expect.any(String), 30, "Monthly", "Paused", undefined],
    ]);
    // 30 + 55 + 5.
    expect(sum(column("Bill payments", "Amount"))).toBe(90);
    expect(sheet("Bill payments").rows.map((row) => row.slice(1, 4))).toEqual([["Gym", "November 2026", 55], ["Gym", "December 2026", undefined], ["Gym", "October 2026", 30], ["Deleted", "2026-09", 5]]);
  });

  it("goals: what is in each now is its moves added up", () => {
    // 500 − 120.40, and 75.
    expect(column("Goals & investments", "Saved")).toEqual([379.6, 75]);
    const moves = sheet("Goal moves").rows;
    const net = (name: string) => moves.filter((row) => row[1] === name).reduce((s, row) => s + (row[2] === "Deposit" ? 1 : -1) * (row[3] as number), 0);
    expect(net("Trip")).toBeCloseTo(379.6, 2);
    expect(net("ETF")).toBe(75);
  });

  it("debts: lent less paid back is what is left, per debt", () => {
    // Newest first: the bank's 1000 − 250.25 − 249.75, then Νίκος's 300 − 100.
    expect(column("Debts & loans", "Left")).toEqual([500, 200]);
    expect(sum(column("Debt payments", "Amount"))).toBe(sum(column("Debts & loans", "Paid back")));
    expect(column("Debt payments", "Who")).toEqual(["Alpha Bank", "Alpha Bank", "Νίκος"]);
  });

  it("cards: each balance as it was read, a deleted card said so, and one never read", () => {
    expect(sheet("Banks & cash").rows).toEqual([
      [at(12, 1), "Alpha", "Bank", 1000.5],
      [at(12, 1), "Deleted card", undefined, 20],
      [at(11, 1), "Alpha", "Bank", 900],
      [undefined, "Wallet", "Cash", undefined],
    ]);
  });

  it("incomes, the plan, the business: a closing adds up to the day's profit", () => {
    expect(sheet("Income").rows).toEqual([
      ["Salary", 1720, "every month on the 30", "Alpha", "Active"],
      ["Old rent", 300, "every month on the 5", undefined, "Archived"],
    ]);
    expect(sheet("Planner").rows).toEqual([
      ["Limit", "Expense", 250, "Monthly", undefined, undefined, "Housing, Μουσική"],
      ["Tax refund", "Income", 120, "Once", "2027-03-01", undefined, undefined],
    ]);
    expect(sum(column("Business", "Amount"))).toBe(135);
    expect(column("Business", "Description")).toEqual(["Till", "Stock", "Coffee"]);
    expect(column("Business", "Notes")).toEqual(["rain", "rain", "for two · rain"]);
  });

  it("the user's own details, and nothing of what the app keeps for itself", () => {
    expect(sheet("My details").rows).toEqual([["Name", "Some One"], ["Email", "someone@example.com"], ["Currency", "EUR"], ["Joined", at(1, 1)]]);
  });

  it("an account with nothing in it: the transactions' heading alone", () => {
    const empty = Object.fromEntries(Object.keys(data).map((key) => [key, key === "profile" ? null : []])) as unknown as AccountData;
    expect(accountSheets(empty, words()).map((s) => [s.name, s.rows.length])).toEqual([["Transactions", 0]]);
  });
});
