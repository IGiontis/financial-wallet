import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { computeBillStatus } from "../bills/billsUtils";
import { computeDebtStatus } from "../debts/debtsUtils";
import { monthlySalary } from "../../test/incomes";
import type { Bill, Debt } from "../../shared/types/IndexTypes";
import { usePaydayOutlook } from "./usePaydayOutlook";

// «Will I make it to pay day?», from the Planner's own lists. Every figure is worked by hand from the day-by-day story.

const lists = vi.hoisted(() => ({ transactions: undefined as unknown, bills: undefined as unknown, debts: undefined as unknown, incomes: [] as unknown[] }));
const settings = vi.hoisted(() => ({ values: {} as Record<string, unknown>, writes: 0 }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: lists.transactions }) }));
vi.mock("../budget/useInvestments", () => ({ useInvestmentGoals: () => ({ data: undefined }) }));
vi.mock("../bills/useBills", () => ({ useBills: () => ({ data: lists.bills }) }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: lists.debts }) }));
vi.mock("../incomes/useIncomes", () => ({ useIncomeList: () => ({ incomes: lists.incomes }) }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({
  useWorkspaceSetting: (key: string, initial: unknown) => [settings.values[key] ?? initial, () => (settings.writes += 1)],
}));

const NOW = new Date(2026, 8, 10, 12); // Thursday 10 September; the pay comes on the 28th.
const LONG_AGO = new Date(2026, 0, 1);
const stamps = { userId: "u", createdAt: LONG_AGO, updatedAt: LONG_AGO };

const phone = () => computeBillStatus({ ...stamps, id: "phone", name: "Phone", amount: 25, categoryId: "c", frequency: "monthly", dueDay: 15, isActive: true, anchorDate: new Date(2026, 8, 1) } as Bill, [], NOW);
const debt = (id: string, direction: "owed_by_me" | "owed_to_me", amount: number, day: number) =>
  computeDebtStatus({ ...stamps, id, person: id, direction, amount, date: LONG_AGO, dueDate: new Date(2026, 8, day) } as Debt, [], NOW);

const outlook = (balance = 1000, lastReadingAt?: Date) => renderHook(() => usePaydayOutlook(NOW, balance, lastReadingAt)).result.current;

beforeEach(() => {
  lists.transactions = [];
  lists.bills = [phone()];
  lists.debts = [debt("Nikos", "owed_by_me", 60, 18), debt("Maria", "owed_to_me", 120, 25)];
  lists.incomes = [monthlySalary(1700, 28, { start: "2026-09" })];
  settings.values = {
    "planner-lines": [{ id: "food", label: "Food", amount: 300, kind: "expense" }],
    "planner-oneoffs": [{ id: "sale", label: "Sale", amount: 200, date: "2026-09-20" }],
  };
  settings.writes = 0;
});

describe("until the pay on the 28th", () => {
  it("takes the bill, the debt and the days' own spending off, and adds what is coming", () => {
    const { outlook: answer, late, unconfirmed } = outlook();
    // Food: 300 over September's 30 days, 10 a day, from the 10th to the 27th — 18 days, 180.
    // 1,000 − 25 − 60 − 180 + 200 + 120 = 1,055; over 18 days 58.61.
    expect(answer).toMatchObject({ known: true, days: 18, start: 1000, bills: 25, commitments: 60, lines: 180, incoming: 320, left: 1055, perDay: 58.61 });
    expect(answer.date).toEqual(new Date(2026, 8, 28));
    expect(late).toEqual([]);
    expect(unconfirmed).toEqual([]);
  });

  it("the path walks the same money, day by day, up to the pay itself", () => {
    const { path, lowest } = outlook().outlook;
    const on = (day: number) => path.find((p) => p.date.getDate() === day)?.balance;
    expect(path).toHaveLength(19);
    expect(on(10)).toBe(990);
    // Six days of food and the phone; then two more and Nikos's 60.
    expect(on(15)).toBe(1000 - 60 - 25);
    expect(on(18)).toBe(1000 - 90 - 25 - 60);
    // The day before the sale is the lowest: ten days of food, the bill, the debt.
    expect(lowest).toBe(1000 - 100 - 25 - 60);
    expect(path.at(-1)).toMatchObject({ pay: true, balance: 1055 - 10 + 1700 });
  });

  it("not enough: the day it runs out", () => {
    // 50, less 10 a day and the phone's 25 on the 15th: 50 − 60 − 25 is under; the 14th closes on 0.
    const { outlook: answer } = outlook(50);
    expect(answer.breaksOn).toEqual(new Date(2026, 8, 15));
    expect(answer.breaksAt).toBe("Phone");
  });
});

describe("what the Planner was told counts here too", () => {
  it("a row switched off there is not counted", () => {
    settings.values["planner-skip"] = ["phone"];
    expect(outlook().outlook).toMatchObject({ bills: 0, left: 1080 });
  });

  it("the pay that already came leaves the next one: the 28th of October", () => {
    settings.values["planner-occurrences"] = { "income:salary:2026-09-28": { state: "received", date: "2026-09-09", amount: 1700 } };
    expect(outlook().outlook.date).toEqual(new Date(2026, 9, 28));
  });

  it("what is stored damaged is left out, and the page stands", () => {
    settings.values = { "planner-lines": "food", "planner-oneoffs": [{ id: "x", label: "X", amount: 500, date: "soon" }], "planner-skip": { a: 1 }, "planner-occurrences": [] };
    // Only the bill and the debts: 1,000 − 25 − 60 + 120.
    expect(outlook().outlook).toMatchObject({ lines: 0, left: 1035 });
  });
});

describe("the pay itself", () => {
  it("late: it is waited for today, so there is no evening to wait for", () => {
    lists.incomes = [monthlySalary(1700, 5, { start: "2026-09" })];
    expect(outlook().outlook).toMatchObject({ known: true, date: new Date(2026, 8, 10), left: 1000 });
  });

  it("maybe in the bank already, by the last reading: not counted twice, the next one is the pay day", () => {
    // Due on the 12th, read on the 9th.
    lists.incomes = [monthlySalary(1700, 12, { start: "2026-09" })];
    expect(outlook(1000, new Date(2026, 8, 9)).outlook.date).toEqual(new Date(2026, 9, 12));
    expect(outlook(1000, new Date(2026, 7, 20)).outlook.date).toEqual(new Date(2026, 8, 12));
  });

  it("no pay planned: to the month's end, both days counted", () => {
    lists.incomes = [];
    // Three more days of food than to the 27th: 1,055 − 30, over 21 days.
    expect(outlook().outlook).toMatchObject({ known: false, days: 21, left: 1025, date: new Date(2026, 8, 30) });
  });
});

it("a debt already closed is not asked for again", () => {
  const nikos = { ...stamps, id: "Nikos", person: "Nikos", direction: "owed_by_me", amount: 60, date: LONG_AGO, dueDate: new Date(2026, 8, 18), isSettled: true } as Debt;
  lists.debts = [{ ...computeDebtStatus(nikos, [], NOW), isSettled: true }];
  expect(outlook().outlook.commitments).toBe(0);
});

it("with the lists still on their way: the money there is, and nothing written anywhere", () => {
  Object.assign(lists, { transactions: undefined, bills: undefined, debts: undefined, incomes: [] });
  settings.values = {};
  expect(outlook(1000).outlook).toMatchObject({ start: 1000, left: 1000, bills: 0, commitments: 0, lines: 0, incoming: 0 });
  expect(settings.writes).toBe(0);
});
