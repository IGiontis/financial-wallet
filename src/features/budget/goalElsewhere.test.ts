import { createElement, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A goal closed with its money gone to a debt, a bill, another goal or an investment, against a small in-memory Firestore
// that refuses as the live rules do. Every figure is worked by hand beside it, and reconciled from what is free to spend.

type Data = Record<string, unknown>;
type Ref = { col: string; id: string };
type Query = { col: string; filters: { field: string; value: unknown }[] };

const fs = vi.hoisted(() => {
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const table = (col: string) => store.get(col) ?? store.set(col, new Map()).get(col)!;
  const refuse = (what: string) => {
    throw Object.assign(new Error(`PERMISSION_DENIED: ${what}`), { code: "permission-denied" });
  };
  const update = (r: { col: string; id: string }, d: Record<string, unknown>) => {
    const now = table(r.col).get(r.id);
    if (!now) return refuse(`update ${r.col}/${r.id}`);
    table(r.col).set(r.id, Object.fromEntries(Object.entries({ ...now, ...d }).filter(([, v]) => v !== "DELETE_FIELD")));
  };
  // A delete of a missing document is refused.
  const remove = (r: { col: string; id: string }) => {
    if (!table(r.col).delete(r.id)) refuse(`delete ${r.col}/${r.id}`);
  };
  /** All of a batch, or none of it. */
  const atomic = (ops: (() => void)[]) => {
    const kept = [...store].map(([col, rows]) => [col, new Map(rows)] as const);
    try {
      ops.forEach((op) => op());
    } catch (error) {
      store.clear();
      kept.forEach(([col, rows]) => store.set(col, rows));
      throw error;
    }
  };
  let auto = 0;
  return { store, table, update, remove, atomic, refuse, nextId: () => `auto-${++auto}`, offline: false };
});

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, col: string) => ({ col }),
  doc: (parent: { col?: string }, col?: string, id?: string): Ref => (col === undefined ? { col: parent.col!, id: fs.nextId() } : { col, id: id! }),
  query: (c: { col: string }, ...filters: Query["filters"]): Query => ({ col: c.col, filters }),
  where: (field: string, _op: string, value: unknown) => ({ field, value }),
  getDocs: async (q: Query) => {
    const docs = [...fs.table(q.col)].filter(([, d]) => q.filters.every((f) => d[f.field] === f.value)).map(([id, d]) => ({ id, ref: { col: q.col, id }, data: () => d }));
    return { docs, size: docs.length };
  },
  // A read of a missing document is refused too.
  getDoc: async (r: Ref) => (fs.table(r.col).has(r.id) ? { id: r.id, ref: r, exists: () => true, data: () => fs.table(r.col).get(r.id) } : fs.refuse(`get ${r.col}/${r.id}`)),
  updateDoc: async (r: Ref, d: Data) => fs.update(r, d),
  deleteDoc: async (r: Ref) => fs.remove(r),
  writeBatch: () => {
    const ops: (() => void)[] = [];
    return {
      set: (r: Ref, d: Data) => ops.push(() => fs.table(r.col).set(r.id, d)),
      update: (r: Ref, d: Data) => ops.push(() => fs.update(r, d)),
      delete: (r: Ref) => ops.push(() => fs.remove(r)),
      commit: async () => {
        if (fs.offline) throw new Error("refused");
        fs.atomic(ops);
      },
    };
  },
  serverTimestamp: () => new Date(2026, 11, 24, 12),
  deleteField: () => "DELETE_FIELD",
}));
vi.mock("../../firebase/config", () => ({ db: {} }));
vi.mock("../../firebase/syncList", () => ({ syncedList: async () => [], noteDeleted: async () => {}, noteDeletions: async () => {}, noteRecreated: async () => {}, noteReset: async () => {} }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

import { deleteContribution, deleteDebtPayment, deleteInvestmentGoal, reopenInvestmentGoal, syncDebtCash, unmarkBillPaid, writeGoalMoney } from "../../firebase/firestore";
import type { Bill, BillPayment, Debt, DebtPayment, InvestmentContribution, InvestmentGoal, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { currentBalance } from "../../shared/utils/balance";
import { goalHeldTotal, realDelta, type MoneyAccount } from "../accounts/accountsUtils";
import { monthlyFlows } from "../analytics/analyticsUtils";
import { billKeys } from "../bills/billCache";
import { computeBillStatus } from "../bills/billsUtils";
import { allDebtCashIds } from "../debts/debtCash";
import { computeDebtStatus } from "../debts/debtsUtils";
import { debtKeys } from "../debts/useDebts";
import { calculateMetrics } from "../overview/overviewUtils";
import { buildStatement } from "../statement/statementUtils";
import { computeFilterTotals } from "../transactions/filterTotals";
import { transactionKeys } from "../transactions/hooks/useTransactions";
import { buildLedger } from "../transactions/ledger";
import { transactionMonth } from "../transactions/transactionMonth";
import { oneRowPerMove } from "../transactions/transfers";
import { cannotTakeBack, goalElsewhereRecords, onlyCardOf, placesFor, shareOut, type MoveAnswer, type Place } from "./goalElsewhere";
import { computeGoalStats } from "./investmentsUtils";
import { investmentKeys, useGoalMoney, useReopenGoal } from "./useInvestments";

const NOV = 10;
const DEC = 11;
const U = "u1";
const at = (d: number, month = DEC, year = 2026) => new Date(year, month, d);
const cents = (n: number) => Math.round(n * 100) / 100 + 0;
const WORDS = { spent: "s", back: "b", moved: "m", fromGoal: "Από τον στόχο «Trip»" };
const LISTS = ["investmentGoals", "investmentContributions", "transactions", "debts", "debtPayments", "bills", "billPayments"];

// ─── What is stored ──────────────────────────────────────────────────────────

type Row = Data & { id: string };
const rowsOf = <T>(col: string) => [...fs.table(col)].map(([id, d]) => ({ ...d, id }) as T);
const records = () => rowsOf<Transaction>("transactions");
const doc = (col: string, id: string, data: Data) => fs.table(col).set(id, { userId: U, createdAt: at(1, NOV), updatedAt: at(1, NOV), ...data });
const tx = (id: string, amount: number, date: Date, accountId: string, extra: Partial<Transaction> = {}) =>
  doc("transactions", id, { type: "income", amount, categoryId: "salary", description: id, date, createdAt: date, updatedAt: date, accountId, ...extra });
/** Money put in a goal: its contribution and, unless `recorded` is off, its record in Transactions. */
const deposit = (id: string, goalId: string, amount: number, accountId: string, heldBy?: string, recorded = true) => {
  const kept = { goalId, contributionType: "deposit" as const, accountId, ...(heldBy ? { heldBy } : {}) };
  doc("investmentContributions", `c-${id}`, { amount, date: at(3, NOV), createdAt: at(3, NOV), ...kept });
  if (recorded) tx(id, amount, at(3, NOV), accountId, { type: "investment", categoryId: "", isInvestmentTransaction: true, isGoalTransaction: true, goalName: goalId, ...kept });
};
const goalDoc = (id: string, more: Data = {}) => doc("investmentGoals", id, { name: id, goalType: "targeted", targetAmount: 700.05, targetPeriod: "custom", isActive: true, isCompleted: false, ...more });

const goals = () =>
  rowsOf<InvestmentGoal>("investmentGoals").map((g): InvestmentGoalWithStats => {
    const stats = computeGoalStats(g, rowsOf<InvestmentContribution>("investmentContributions").filter((c) => c.goalId === g.id));
    return stats.status === "completed" ? { ...stats, isCompleted: true } : stats;
  });
const goal = (id = "Trip") => goals().find((g) => g.id === id)!;
const debts = () => rowsOf<Debt>("debts").map((d) => computeDebtStatus(d, rowsOf<DebtPayment>("debtPayments")));
const bills = () => rowsOf<Bill>("bills").map((b) => computeBillStatus(b, rowsOf<BillPayment>("billPayments").filter((p) => p.billId === b.id)));
const places = () => placesFor("Trip", { debts: debts(), bills: bills(), goals: goals() });
const place = (id: string) => Object.values(places()).flat().find((p) => p.id === id)!;

const without = (row: Row, ...fields: string[]) => Object.fromEntries(Object.entries(row).filter(([k]) => !fields.includes(k))) as Row;
const tidy = (rows: Row[], ...fields: string[]) => rows.map((row) => without(row, "updatedAt", ...fields)).sort((a, b) => a.id.localeCompare(b.id));
/** Every document, but for when it was last touched. */
const everything = () => Object.fromEntries(LISTS.map((col) => [col, tidy(rowsOf<Row>(col))]));

let made = 0;
const recordsFor = (to: Place, answer: Partial<MoveAnswer> = {}) => goalElsewhereRecords(goal(), records(), { place: to, date: at(24), ...answer }, WORDS, () => `new-${++made}`);
const move = async (to: Place, answer: Partial<MoveAnswer> = {}) => {
  const out = recordsFor(to, answer);
  await writeGoalMoney(U, "Trip", out);
  return out;
};
const reopen = () => reopenInvestmentGoal(U, "Trip", goal().ended!);

// ─── What the screens say ────────────────────────────────────────────────────

/** What the records did to each card, what is set aside, and what is free to spend. */
const money = (list = records()): Record<string, number> => {
  const cards: Record<string, number> = {};
  for (const r of list) cards[r.accountId ?? "none"] = cents((cards[r.accountId ?? "none"] ?? 0) + realDelta(r));
  return { ...Object.fromEntries(Object.entries(cards).filter(([, v]) => v !== 0)), aside: cents(goalHeldTotal(list)), free: currentBalance(list) };
};

/** [in, out, from goals, net] of a month, by every screen that says it. */
function screens(month: Date, list = records()) {
  const from = new Date(month.getFullYear(), month.getMonth(), 1);
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59, 999);
  const inMonth = list.filter((r) => (r.date as Date) >= from && (r.date as Date) <= to);
  const m = calculateMetrics(inMonth);
  const l = computeFilterTotals(oneRowPerMove(inMonth));
  const c = transactionMonth(list, from).totals;
  const b = buildLedger(list, { from, to, now: to });
  const [f] = monthlyFlows(list, from, to);
  const s = buildStatement(list, from, to, (id) => ({ label: id, icon: "" }));
  return {
    overview: [m.totalIncome, m.totalExpenses, m.fromGoals, m.netIncome].map(cents),
    list: [l.earned, l.spent, l.fromGoals, l.net].map(cents),
    calendar: [c.earned, c.spent, c.fromGoals, c.net].map(cents),
    ledger: [b.in, b.out, b.fromGoals, b.net].map(cents),
    statistics: [f.income, f.expenses, f.fromGoals, f.net].map(cents),
    statement: [s.income, s.expenses, s.fromGoals, s.net].map(cents),
  };
}
const expectMonth = (month: Date, figures: [number, number, number, number], list = records()) =>
  expect(screens(month, list)).toEqual({ overview: figures, list: figures, calendar: figures, ledger: figures, statistics: figures, statement: figures });

// ─── The trip ────────────────────────────────────────────────────────────────
//
// 333,33 from Eurobank handed to Athanasia and 366,72 kept in Revolut = 700,05. The «Car» has 100 of its 600, in Revolut.
//
//   Eurobank   2.000 − 333,33               = 1.666,67
//   Revolut                                 =   500,00   (366,72 + 100 of it set aside)
//   free       2.166,67 − 466,72            = 1.699,95

const BEFORE = { eurobank: 1666.67, revolut: 500, aside: 466.72, free: 1699.95 };
const OWN = 700.05;
const seed = (recorded = true) => {
  tx("pay", 2000, at(1), "eurobank");
  tx("savings", 500, at(1, NOV), "revolut");
  goalDoc("Trip");
  deposit("d1", "Trip", 333.33, "eurobank", "Athanasia", recorded);
  deposit("d2", "Trip", 366.72, "revolut", undefined, recorded);
  goalDoc("Car", { targetAmount: 600 });
  deposit("d3", "Car", 100, "revolut");
  goalDoc("Fund", { goalType: "open", targetAmount: undefined });
  doc("debts", "nikos", { person: "Nikos", direction: "owed_by_me", amount: 500, date: at(1, NOV) });
  doc("debts", "bank", { person: "Piraeus", label: "Loan", direction: "owed_by_me", amount: 1200, date: at(24, NOV), interestRate: 12, termMonths: 12 });
  doc("bills", "power", { name: "Power", amount: 240.1, categoryId: "home", frequency: "monthly", dueDay: 28, isActive: true, createdAt: at(1) });
  doc("bills", "insurance", { name: "Insurance", amount: 900, categoryId: "car", frequency: "yearly", dueDay: 30, dueMonth: 11, isActive: true, createdAt: at(1) });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, DEC, 24, 12));
  fs.store.clear();
  fs.offline = false;
  made = 0;
});
afterEach(() => vi.useRealTimers());

interface Case {
  name: string;
  to: string;
  accountId?: string;
  money: Record<string, number>;
  month: [number, number, number, number];
  /** What the goal gave, what was left over, what was added to it. */
  share: [number, number, number];
  there: () => unknown;
  after: unknown;
  /** Takes back only what was written at the place, as its own page does. */
  undo: (paymentId?: string) => Promise<unknown>;
}

const undoRepayment = async (id?: string) => {
  const cash = records().filter((r) => r.debtPaymentId === id).map((r) => r.id);
  await deleteDebtPayment(U, id!);
  await syncDebtCash(U, [], allDebtCashIds("", [id!]), cash);
};
const undoBill = (id?: string) => unmarkBillPaid(U, rowsOf<BillPayment>("billPayments").find((p) => p.id === id)!);
const undoDeposits = (goalId: string) => async () => {
  for (const c of rowsOf<InvestmentContribution>("investmentContributions").filter((it) => it.goalId === goalId && it.id.startsWith("new-"))) await deleteContribution(U, c);
};

const CASES: Case[] = [
  {
    // 500 leaves Eurobank and her 333,33 comes back to it: 1.500. 466,72 − 366,72 = 100 still aside, free 1.900: 200,05 more.
    name: "a debt",
    to: "nikos",
    accountId: "eurobank",
    money: { eurobank: 1500, revolut: 500, aside: 100, free: 1900 },
    month: [2000, 0, 0, 2000],
    share: [500, 200.05, 0],
    there: () => [debts().find((d) => d.id === "nikos")!.remaining, debts().find((d) => d.id === "nikos")!.isSettled],
    after: [0, true],
    undo: undoRepayment,
  },
  {
    // 30 days at 12% of 1.200 are 1.200 × 0,12 × 30 / 365 = 11,84 of interest, the only spending; 1.200 − 688,21 = 511,79 still owed.
    // Eurobank 1.666,67 + 333,33 − 700,05 = 1.299,95. Nothing is left over: free as it was.
    name: "a loan, with its interest",
    to: "bank",
    accountId: "eurobank",
    money: { eurobank: 1299.95, revolut: 500, aside: 100, free: 1699.95 },
    month: [2000, 11.84, 11.84, 2000],
    share: [700.05, 0, 0],
    there: () => debts().find((d) => d.id === "bank")!.remaining,
    after: 511.79,
    undo: undoRepayment,
  },
  {
    // 240,10 leaves Revolut: 259,90. All her 333,33 comes back: 2.000. Free 2.259,90 − 100 = 2.159,90: 459,95 more.
    name: "a bill",
    to: "power",
    accountId: "revolut",
    money: { eurobank: 2000, revolut: 259.9, aside: 100, free: 2159.9 },
    month: [2000, 240.1, 240.1, 2000],
    share: [240.1, 459.95, 0],
    there: () => rowsOf<BillPayment>("billPayments").map((p) => [p.billId, p.periodKey, p.amount]),
    after: [["power", "2026-12", 240.1]],
    undo: undoBill,
  },
  {
    // 900 leaves Eurobank: 1.666,67 + 333,33 − 900 = 1.100. The goal gave 700,05; the other 199,95 is ordinary spending.
    name: "a bill dearer than the goal",
    to: "insurance",
    accountId: "eurobank",
    money: { eurobank: 1100, revolut: 500, aside: 100, free: 1500 },
    month: [2000, 900, 700.05, 1800.05],
    share: [700.05, 0, 199.95],
    there: () => rowsOf<BillPayment>("billPayments").map((p) => [p.billId, p.amount]),
    after: [["insurance", 900]],
    undo: undoBill,
  },
  {
    // The Car takes 500: her 333,33, still with her, and 166,67 of Revolut's. No card moves. Aside 100 + 166,67 = 266,67.
    name: "another goal",
    to: "Car",
    money: { eurobank: 1666.67, revolut: 500, aside: 266.67, free: 1900 },
    month: [2000, 0, 0, 2000],
    share: [500, 200.05, 0],
    there: () => [goal("Car").totalSaved, goal("Car").status],
    after: [600, "completed"],
    undo: undoDeposits("Car"),
  },
  {
    // All of it leaves Eurobank for the fund: 1.666,67 + 333,33 − 700,05 = 1.299,95.
    name: "an investment",
    to: "Fund",
    accountId: "eurobank",
    money: { eurobank: 1299.95, revolut: 500, aside: 100, free: 1699.95 },
    month: [2000, 0, 0, 2000],
    share: [700.05, 0, 0],
    there: () => goal("Fund").totalSaved,
    after: 700.05,
    undo: undoDeposits("Fund"),
  },
];

describe.each(CASES)("the money goes to $name", ({ to, accountId, money: figures, month, share: [given, left, added], there, after, undo }) => {
  beforeEach(() => seed());

  it("counts once on every screen, and opened again leaves not one record or cent changed", async () => {
    const before = everything();
    const thereBefore = there();
    expect(money()).toEqual(BEFORE);
    expectMonth(at(1), [2000, 0, 0, 2000]);
    expect(shareOut(place(to), OWN)).toEqual({ total: cents(given + added), given, left, added });

    const { ended } = await move(place(to), { accountId });
    expect(money()).toEqual(figures);
    // The other way round: what is free changes by what was left over, less what was added.
    expect(cents(figures.free - BEFORE.free)).toBe(cents(left - added));
    expectMonth(at(1), month);
    expect(there()).toEqual(after);
    expect([goal().totalSaved, ended.saved, ended.spent, ended.to?.amount]).toEqual([0, OWN, 0, given]);
    // All that left the goal is in its withdrawals, whatever became of it.
    expect(cents(rowsOf<InvestmentContribution>("investmentContributions").filter((c) => c.goalId === "Trip" && c.contributionType === "withdrawal").reduce((n, c) => n + c.amount, 0))).toBe(OWN);
    // What was put aside in the month did not grow by money put aside before.
    if (to === "Car") expect(monthlyFlows(records(), at(1), at(31))[0].goals).toBe(0);

    await reopen();
    expect(everything()).toEqual(before);
    expect(there()).toEqual(thereBefore);
    expect(money()).toEqual(BEFORE);
  });

  it("undone from its own page: the goal stays closed, all of its money is free, and it can still open again", async () => {
    const before = everything();
    const { ended } = await move(place(to), { accountId });
    await undo(ended.to?.paymentId);
    const { free, aside } = money();
    expect([free, aside]).toEqual([cents(BEFORE.free + OWN), 100]);
    expectMonth(at(1), [2000, 0, 0, 2000]);
    expect(goal().ended?.how).toBe("moved");
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("the goal deleted after: what was written at the place stays whole and names no goal", async () => {
    await move(place(to), { accountId });
    await deleteInvestmentGoal(U, "Trip");
    expect(there()).toEqual(after);
    for (const col of ["transactions", "debtPayments"]) expect(rowsOf<Transaction>(col).filter((r) => r.goalId === "Trip" || r.fromGoalId || r.fromGoalAmount)).toEqual([]);
    expectMonth(at(1), [2000, month[1], 0, cents(2000 - month[1])]);
  });

  it("the screens' lists hold what the server holds: at once, after opening it again, and as before when refused", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const lists: [readonly unknown[], () => unknown][] = [
      [investmentKeys.goals(U), () => rowsOf("investmentGoals")],
      [investmentKeys.contributions(U), () => rowsOf("investmentContributions")],
      [transactionKeys.all(U), records],
      [debtKeys.all(U), debts],
      [billKeys.all(U), bills],
    ];
    for (const [key, server] of lists) client.setQueryData(key, server());
    const plain = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(plain).sort((a, b) => String((a as Row)?.id).localeCompare(String((b as Row)?.id)))
        : value && typeof value === "object" && !(value instanceof Date)
          ? Object.fromEntries(Object.entries(value).filter(([k, v]) => k !== "createdAt" && k !== "updatedAt" && v !== undefined).map(([k, v]) => [k, plain(v)]))
          : value;
    const onScreen = () => lists.map(([key]) => plain(client.getQueryData(key)));
    const onServer = () => lists.map(([, server]) => plain(server()));
    const { result } = renderHook(() => ({ end: useGoalMoney(), reopen: useReopenGoal() }), { wrapper });
    const before = onServer();
    const out = recordsFor(place(to), { accountId });

    fs.offline = true;
    await act(() => result.current.end.mutateAsync({ goalId: "Trip", records: out }).catch(() => undefined));
    expect(onServer()).toEqual(before);
    expect(onScreen()).toEqual(before);
    fs.offline = false;

    await act(() => result.current.end.mutateAsync({ goalId: "Trip", records: out }));
    expect(onServer()).not.toEqual(before);
    expect(onScreen()).toEqual(onServer());
    await act(() => result.current.reopen.mutateAsync({ goalId: "Trip", ended: out.ended }));
    expect(onServer()).toEqual(before);
    expect(onScreen()).toEqual(before);
  });
});

describe("what is written", () => {
  beforeEach(() => seed());

  it("names each other: the withdrawals the record they paid, the record the goal and how much of it", async () => {
    const { ended, transactions, billPayments } = await move(place("power"), { accountId: "revolut" });
    const expense = transactions.find((r) => r.data.type === "expense")!;
    expect(expense.data).toMatchObject({ billId: "power", categoryId: "home", amount: 240.1, fromGoalId: "Trip", fromGoalAmount: 240.1, notes: WORDS.fromGoal });
    expect(billPayments).toMatchObject([{ id: ended.to?.paymentId, data: { transactionId: expense.id, amount: 240.1 } }]);
    expect(transactions.filter((r) => r.data.paidExpenseId === expense.id).map((r) => [r.data.amount, r.data.heldBy, r.data.notes])).toEqual([[240.1, "Athanasia", "m"]]);
    expect(ended.to).toEqual({ kind: "bill", id: "power", name: "Power", amount: 240.1, paymentId: billPayments![0].id });
  });

  it("a loan's repayment carries the goal, so the debt's next sync writes the same rows again", async () => {
    const { debtPayments, transactions } = await move(place("bank"), { accountId: "eurobank" });
    expect(debtPayments![0].data).toMatchObject({ amount: 700.05, fromGoalId: "Trip", fromGoalAmount: 700.05 });
    const rows = transactions.filter((r) => r.data.debtId).map((r) => [r.data.debtPart, r.data.amount, r.data.fromGoalAmount]);
    expect(rows.sort()).toEqual([["interest", 11.84, 11.84], ["principal", 688.21, 688.21]]);
  });

  it("a bill whose amount changes is paid what it came to", async () => {
    await move(place("power"), { accountId: "revolut", price: 199.99 });
    // 500 − 199,99; 700,05 − 199,99 = 500,06 more is free.
    expect(money()).toEqual({ eurobank: 2000, revolut: 300.01, aside: 100, free: 2200.01 });
  });

  it("money with no record in Transactions goes to the other goal without one, and moves nothing", async () => {
    fs.store.clear();
    seed(false);
    // 2.500 in the cards, 100 of it aside.
    expect(money()).toEqual({ eurobank: 2000, revolut: 500, aside: 100, free: 2400 });
    const before = everything();
    const { transactions, contributions } = await move(place("Car"));
    expect([transactions, contributions.filter((c) => c.data.goalId === "Car").map((c) => c.data.amount)]).toEqual([[], [500]]);
    expect(money()).toEqual({ eurobank: 2000, revolut: 500, aside: 100, free: 2400 });
    expect(goal("Car").totalSaved).toBe(600);
    await reopen();
    expect(everything()).toEqual(before);
  });
});

describe("where it can go", () => {
  beforeEach(() => seed());

  it("what I owe, bills by their day, goals still filling and investments; never itself, nor what is closed or full", () => {
    doc("debts", "maria", { person: "Maria", direction: "owed_to_me", amount: 50, date: at(1, NOV) });
    doc("debts", "old", { person: "Old", direction: "owed_by_me", amount: 50, date: at(1, NOV) });
    doc("debtPayments", "p", { debtId: "old", amount: 50, date: at(2, NOV) });
    doc("bills", "off", { name: "Off", amount: 5, categoryId: "home", frequency: "monthly", isActive: false });
    goalDoc("Full", { targetAmount: 10 });
    deposit("d9", "Full", 10, "revolut");
    goalDoc("Closed", { ended: { how: "back", on: "2026-12-01", saved: 0, spent: 0, contributionIds: [], transactionIds: [] } });
    const names = Object.fromEntries(Object.entries(places()).map(([kind, list]) => [kind, list.map((p) => p.name)]));
    expect(names).toEqual({ debt: ["Nikos", "Loan"], bill: ["Power", "Insurance"], goal: ["Car"], invest: ["Fund"] });
  });

  it("the card is known only when all of the money is in one, with nobody and on record", () => {
    const accounts: MoneyAccount[] = [
      { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
      { id: "revolut", name: "Revolut", kind: "bank" },
    ];
    expect(onlyCardOf(goal(), records(), accounts)).toBeUndefined();
    expect(onlyCardOf(goal("Car"), records(), accounts)).toBe("revolut");
  });
});

describe("the goal cannot open again when the other no longer has the money", () => {
  beforeEach(() => seed());
  const verdict = () => cannotTakeBack(goal(), goals(), records());

  it.each(["Car", "Fund"])("%s: free to open, then used, closed, or gone", async (to) => {
    await move(place(to), { accountId: "eurobank" });
    expect(verdict()).toBeUndefined();
    fs.update({ col: "investmentGoals", id: to }, { ended: { how: "back", on: "2026-12-24", saved: 0, spent: 0, contributionIds: [], transactionIds: [] } });
    expect(verdict()).toBe("closed");
    fs.update({ col: "investmentGoals", id: to }, { ended: "DELETE_FIELD" });
    // All but 50 of it taken out.
    doc("investmentContributions", "out", { goalId: to, amount: goal(to).totalSaved - 50, contributionType: "withdrawal", date: at(24), accountId: "revolut" });
    expect(verdict()).toBe("used");
    await deleteInvestmentGoal(U, to);
    expect(verdict()).toBeUndefined();
  });

  it("a debt or a bill gives it back whatever happened since", async () => {
    await move(place("nikos"), { accountId: "eurobank" });
    expect(verdict()).toBeUndefined();
  });
});
