import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { MONTHS_EACH_WAY, useCalendarSources } from "./useCalendarSources";
import { calendarItems, monthTotals } from "./calendarDays";
import { buildPlan, type OneOff } from "../plannerPage/plannerUtils";
import { occurrenceKey } from "../plannerPage/plannerActuals";
import { computeBillStatus } from "../bills/billsUtils";
import { incomeOccurrenceKey } from "../incomes/incomesUtils";
import { monthlyIncome, monthlySalary } from "../../test/incomes";
import type { Bill, DebtWithStatus, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";

// What every day of the calendar is read from, gathered once: seen here through the days
// themselves (`calendarItems`). Friday 16 October 2026.

const data = vi.hoisted(() => ({ bills: undefined as unknown, debts: undefined as unknown, goals: undefined as unknown, transactions: undefined as unknown, loading: "" }));
const settings = vi.hoisted(() => new Map<string, unknown>());
const query = (name: "bills" | "debts" | "goals" | "transactions") => ({ data: data[name], isLoading: data.loading === name });

vi.mock("../bills/useBills", () => ({ useBills: () => query("bills") }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => query("debts") }));
vi.mock("../budget/useInvestments", () => ({ useInvestmentGoals: () => query("goals") }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => query("transactions"), useCreateTransaction: vi.fn(), useDeleteTransaction: vi.fn() }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ latest: undefined }) }));
vi.mock("../incomes/useIncomesMigration", () => ({ useIncomesMigration: () => ({ pending: false }) }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({
  useWorkspace: () => ({ data: {}, isLoading: false }),
  useWorkspaceMissing: (...keys: string[]) => keys.every((key) => !settings.has(key)),
  useWorkspaceSetting: (key: string, initial: unknown) => {
    // The same object from one render to the next, as the real one gives.
    if (!settings.has(`default:${key}`)) settings.set(`default:${key}`, initial);
    return [settings.get(key) ?? settings.get(`default:${key}`), vi.fn()];
  },
}));

const NOW = new Date(2026, 9, 16, 12);
const JAN = new Date(2026, 0, 1);
const month = (m: number, y = 2026) => new Date(y, m, 1);
const salary = monthlySalary(1450, 30, { start: "2026-10" });
const bill = (id: string, name: string, amount: number, dueDay: number) =>
  computeBillStatus({ id, userId: "u", name, amount, categoryId: "c", frequency: "monthly", dueDay, isActive: true, anchorDate: month(9), createdAt: month(9), updatedAt: month(9) } as Bill, [], NOW);
const goal = { id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "monthly", monthlyRequired: 100, currentPeriodSaved: 100, isActive: true, isCompleted: false, createdAt: JAN, updatedAt: JAN } as unknown as InvestmentGoalWithStats;
const debt = (over: Partial<DebtWithStatus>) => ({ id: "iou", userId: "u", person: "Nikos", direction: "owed_by_me", amount: 80, paid: 0, remaining: 80, payments: [], isSettled: false, date: JAN, createdAt: JAN, updatedAt: JAN, ...over }) as unknown as DebtWithStatus;
const bonus: OneOff = { id: "bonus", label: "Bonus", amount: 120.5, date: "2026-10-20" };

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  settings.clear();
  Object.assign(data, { bills: [], debts: [], goals: [], transactions: [], loading: "" });
  settings.set("incomes", [salary]);
});

const read = () => renderHook(() => useCalendarSources()).result.current;
/** A month as the calendar would list it: day, name, amount, in or out, and where it stands. */
const list = (m = month(9)) => calendarItems(m, read().sources).map((i) => [i.date.getDate(), i.label, i.direction === "in" ? i.amount : -i.amount, i.state]);

describe("the days", () => {
  it("bills, incomes, extra incomes, debts and goals, each on its own day", () => {
    data.bills = [bill("rent", "Rent", 400, 28)];
    data.goals = [goal];
    data.debts = [debt({ dueDate: new Date(2026, 10, 10) })];
    settings.set("planner-oneoffs", [bonus]);
    expect(list()).toEqual([
      [20, "Bonus", 120.5, "todo"],
      [28, "Rent", -400, "todo"],
      [30, "Salary", 1450, "todo"],
    ]);
    expect(list(month(10))).toEqual([
      [1, "Trip", -100, "todo"],
      [10, "Nikos", -80, "todo"],
      [28, "Rent", -400, "todo"],
      [30, "Salary", 1450, "todo"],
    ]);
  });

  it("a month here brings and takes what the Planner says of it", () => {
    data.bills = [bill("rent", "Rent", 400, 28)];
    data.goals = [goal];
    data.debts = [debt({ dueDate: new Date(2026, 10, 10) })];
    settings.set("planner-oneoffs", [bonus, { ...bonus, id: "coupon", label: "Coupon", amount: 33.3, date: "2026-11-05", every: 3 }]);
    const plan = buildPlan({ bills: data.bills as never, goals: [goal], debts: data.debts as never, incomes: [salary], oneOffs: settings.get("planner-oneoffs") as OneOff[], horizon: 2, now: NOW });
    const planned = (sign: 1 | -1) => Math.round(plan.events.filter((e) => e.date.getMonth() === 10 && sign * e.amount > 0).reduce((sum, e) => sum + sign * e.amount, 0) * 100) / 100;
    const totals = monthTotals(calendarItems(month(10), read().sources));
    // By hand: 1.450 + 33,30 in; 100 + 80 + 400 out.
    expect([totals.in, totals.out]).toEqual([1483.3, 580]);
    expect([planned(1), planned(-1)]).toEqual([1483.3, 580]);
  });

  it("an extra income the Planner has switched off is not on it, nor a goal or a debt", () => {
    data.goals = [goal];
    data.debts = [debt({ dueDate: new Date(2026, 10, 10) })];
    settings.set("planner-oneoffs", [bonus]);
    settings.set("planner-skip", ["bonus", "trip", "iou"]);
    expect(list()).toEqual([[30, "Salary", 1450, "todo"]]);
    expect(list(month(10))).toEqual([[30, "Salary", 1450, "todo"]]);
  });

  it("rubbish kept on the account is passed by, not shown and not fatal", () => {
    settings.set("planner-oneoffs", [bonus, { id: "x", label: "No day", amount: 5, date: "soon" }, { id: "y", label: "Nothing", amount: 0, date: "2026-10-21" }, null]);
    settings.set("planner-skip", "everything");
    settings.set("planner-occurrences", ["?"]);
    expect(list().map((row) => row[1])).toEqual(["Bonus", "Salary"]);
  });
});

describe("what was said about one time", () => {
  const key = incomeOccurrenceKey(salary.id, "2026-10-30");

  it("not coming: not on the calendar that month, and there the next", () => {
    settings.set("planner-occurrences", { [key]: { state: "skipped" } });
    expect(list()).toEqual([]);
    expect(list(month(10))).toEqual([[30, "Salary", 1450, "todo"]]);
  });

  it("moved, for another amount: on its new day", () => {
    settings.set("planner-occurrences", { [key]: { date: "2026-11-02", amount: 1500 } });
    expect(list()).toEqual([]);
    expect(list(month(10))[0]).toEqual([2, "Salary", 1500, "todo"]);
  });

  it("came: on the day it came, for what came", () => {
    data.transactions = [{ id: "t", userId: "u", type: "income", amount: 1440, categoryId: "c", description: "Salary", date: new Date(2026, 9, 14), createdAt: NOW, updatedAt: NOW, incomeId: salary.id, incomeDue: "2026-10-30" } as Transaction];
    expect(list()).toEqual([[14, "Salary", 1440, "done"]]);
  });

  describe("an extra income", () => {
    const own = occurrenceKey("oneoff", "bonus", new Date(2026, 9, 20));
    const say = (said: object, entry: OneOff = bonus) => {
      settings.set("planner-oneoffs", [entry]);
      settings.set("planner-occurrences", { [own]: said });
    };
    const bonusIn = (m = month(9)) => list(m).filter((row) => row[1] === "Bonus");

    it("moved is on its new day", () => {
      say({ date: "2026-10-25" });
      expect(bonusIn()).toEqual([[25, "Bonus", 120.5, "todo"]]);
    });

    it("moved to another month, for another amount: there, and no longer here", () => {
      say({ date: "2026-11-03", amount: 90 });
      expect(bonusIn()).toEqual([]);
      expect(bonusIn(month(10))).toEqual([[3, "Bonus", 90, "todo"]]);
    });

    it("not coming is nowhere", () => {
      say({ state: "skipped" });
      expect(bonusIn()).toEqual([]);
    });

    it("came: on the day it came, for what came", () => {
      say({ state: "received", date: "2026-10-14", amount: 100 });
      expect(bonusIn()).toEqual([[14, "Bonus", 100, "done"]]);
    });

    it("still waited for, its day gone, wants an answer", () => {
      say({ state: "waiting", date: "2026-10-12" });
      expect(bonusIn()).toEqual([[12, "Bonus", 120.5, "late"]]);
    });

    it("one time of a repeat moved leaves the others where they are", () => {
      say({ date: "2026-10-25" }, { ...bonus, repeat: "monthly" } as OneOff);
      expect(bonusIn()).toEqual([[25, "Bonus", 120.5, "todo"]]);
      expect(bonusIn(month(10))).toEqual([[20, "Bonus", 120.5, "todo"]]);
    });

    it("something said about a day the entry no longer has puts nothing on the calendar", () => {
      say({ date: "2026-10-25" }, { ...bonus, date: "2026-10-22" });
      expect(bonusIn()).toEqual([[22, "Bonus", 120.5, "todo"]]);
    });

    it("is on the day, and for the amount, the plan has it", () => {
      say({ date: "2026-11-03", amount: 90 });
      const overrides = settings.get("planner-occurrences") as Record<string, object>;
      const event = buildPlan({ bills: [], goals: [], oneOffs: [bonus], now: NOW, horizon: 2, actuals: { transactions: [], debts: [], overrides } } as never).events.find((e) => e.oneOffId === "bonus")!;
      expect(bonusIn(event.date)).toEqual([[event.date.getDate(), "Bonus", event.amount, "todo"]]);
    });
  });
});

describe("debts", () => {
  const paid = { id: "p1", amount: 80, date: new Date(2026, 9, 6) };

  it("one paid off keeps the days it was paid on, and asks for nothing more", () => {
    data.debts = [debt({ isSettled: true, remaining: 0, paid: 80, payments: [paid] as never, dueDate: new Date(2026, 9, 25) })];
    expect(list()).toEqual([
      [6, "Nikos", -80, "done"],
      [30, "Salary", 1450, "todo"],
    ]);
  });

  it("money lent is not something you pay", () => {
    data.debts = [debt({ direction: "owed_to_me", dueDate: new Date(2026, 9, 25), payments: [paid] as never })];
    expect(list()).toEqual([[30, "Salary", 1450, "todo"]]);
  });
});

describe("how far it goes", () => {
  it("a year either way, whole months, with the incomes to the last day of the last", () => {
    const { first, last } = read();
    expect(MONTHS_EACH_WAY).toBe(12);
    expect([first, last]).toEqual([month(9, 2025), month(9, 2027)]);
    expect(list(month(9, 2027))).toEqual([[30, "Salary", 1450, "todo"]]);
  });

  it("an income that starts later is marked on its first day only", () => {
    settings.set("incomes", [monthlyIncome("rent-in", "Rent I collect", 400, 5, { start: "2027-02" })]);
    const { sources } = read();
    expect(calendarItems(month(0, 2027), sources)).toEqual([]);
    expect(calendarItems(month(1, 2027), sources).map((i) => [i.label, i.first])).toEqual([["Rent I collect", true]]);
    expect(calendarItems(month(2, 2027), sources).map((i) => i.first)).toEqual([undefined]);
  });
});

describe("before the lists have come", () => {
  it("all of them here: nothing missing, even with nothing in them", () => {
    expect(read()).toMatchObject({ isLoading: false, missing: false });
  });

  it.each(["bills", "debts", "goals", "transactions"] as const)("%s still on the way: loading, and missing until there is an answer", (name) => {
    data[name] = undefined;
    data.loading = name;
    expect(read()).toMatchObject({ isLoading: true, missing: true });
    data.loading = ""; // failed: no longer loading, and still no answer
    expect(read()).toMatchObject({ isLoading: false, missing: true });
  });

  it("the incomes not read yet are missing, not «none»", () => {
    settings.delete("incomes");
    expect(read().missing).toBe(true);
  });
});
