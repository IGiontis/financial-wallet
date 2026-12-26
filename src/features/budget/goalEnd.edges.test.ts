import { createElement, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A goal ended, opened again and deleted, against a small in-memory Firestore
// that refuses as the live rules do. Every figure is worked by hand beside it,
// and read from the cards' side as well as from the month's.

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

import { deleteContribution, deleteInvestmentGoal, deleteTransaction, writeGoalMoney, reopenInvestmentGoal, updateTransaction } from "../../firebase/firestore";
import type { InvestmentContribution, InvestmentGoal, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { currentBalance } from "../../shared/utils/balance";
import { startOfDay } from "../../shared/utils/dates";
import { goalHeldTotal, projectedTotal, readCheckIns, realDelta, type MoneyAccount } from "../accounts/accountsUtils";
import { categoryTrend, monthlyFlows, spendingWaterfall } from "../analytics/analyticsUtils";
import { calculateMetrics, calculateMoneyLeft } from "../overview/overviewUtils";
import { lineMonthSpend } from "../plannerPage/lineSpending";
import { buildPlan } from "../plannerPage/plannerUtils";
import { buildStatement } from "../statement/statementUtils";
import { computeFilterTotals } from "../transactions/filterTotals";
import { transactionKeys, useDeleteTransaction } from "../transactions/hooks/useTransactions";
import { buildLedger } from "../transactions/ledger";
import { transactionMonth } from "../transactions/transactionMonth";
import { oneRowPerMove } from "../transactions/transfers";
import { goalHeadline } from "./components/goalDisplay";
import { goalsSummary } from "./components/goalOverview";
import { goalEndRecords, goalExpenses, goalSpendRecords, goalSpent, payableExpenses, type GoalEndAnswer, type GoalSpendAnswer } from "./goalEnd";
import { collected, goalDeletion } from "./goalHolding";
import { payParts, stillToPay, withPartDone } from "./goalParts";
import { contributionsWithRefund, countedContributions, refundRecords, withRefund } from "./goalRefund";
import { pairOldGoalSpends, tieToWrite } from "./goalSpending";
import { computeGoalStats } from "./investmentsUtils";
import { investmentKeys, useDeleteGoal, useGoalMoney, useReopenGoal } from "./useInvestments";

const NOV = 10;
const DEC = 11;
const U = "u1";
const at = (d: number, month = DEC, year = 2026) => new Date(year, month, d);
const cents = (n: number) => Math.round(n * 100) / 100 + 0;
const WORDS = { spent: "s", back: "b", fromGoal: "Από τον στόχο «Trip»" };

// ─── What is stored ──────────────────────────────────────────────────────────

const put = (tx: Transaction) => {
  const { id, ...data } = tx;
  fs.table("transactions").set(id, data as unknown as Data);
};
const rowsOf = <T>(col: string) => [...fs.table(col)].map(([id, d]) => ({ ...d, id }) as T);
const records = () => rowsOf<Transaction>("transactions");
const one = (id: string) => records().find((t) => t.id === id)!;
const tx = (id: string, amount: number, date: Date, accountId: string | undefined, extra: Partial<Transaction> = {}) =>
  put({ id, userId: U, type: "expense", amount, categoryId: "travel", description: id, date, createdAt: date, updatedAt: date, accountId, ...extra } as Transaction);

const contribute = (id: string, amount: number, date: Date, extra: Partial<InvestmentContribution> = {}) =>
  fs.table("investmentContributions").set(id, { userId: U, goalId: "trip", amount, contributionType: "deposit", date, createdAt: date, updatedAt: date, ...extra });
/** A move of the goal: its contribution and, unless `recorded` is off, its record in Transactions. */
const move = (id: string, amount: number, date: Date, accountId: string, extra: Partial<Transaction> = {}, recorded = true) => {
  const contributionType = extra.contributionType ?? "deposit";
  contribute(`c-${id}`, amount, date, { contributionType, accountId, heldBy: extra.heldBy, paidExpenseId: extra.paidExpenseId });
  if (recorded) tx(id, amount, date, accountId, { type: "investment", categoryId: "", description: "Trip", isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType, ...extra });
};
const goalDoc = (more: Partial<InvestmentGoal> = {}) =>
  fs.table("investmentGoals").set("trip", { userId: U, name: "Trip", goalType: "targeted", targetAmount: 700.05, targetPeriod: "custom", isActive: true, isCompleted: false, createdAt: at(1, NOV), updatedAt: at(1, NOV), ...more });
/** The goal as the screens have it (`useInvestmentGoals`). */
const goal = (): InvestmentGoalWithStats => {
  const stats = computeGoalStats(rowsOf<InvestmentGoal>("investmentGoals").find((g) => g.id === "trip")!, countedContributions(rowsOf<InvestmentContribution>("investmentContributions")));
  return stats.status === "completed" ? { ...stats, isCompleted: true } : stats;
};

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
const without = (row: Data & { id: string }, ...fields: string[]) => Object.fromEntries(Object.entries(row).filter(([k]) => !fields.includes(k))) as Data & { id: string };
/** Every document, but for when it was last touched. */
const everything = () =>
  Object.fromEntries(["investmentGoals", "investmentContributions", "transactions"].map((col) => [col, rowsOf<Data & { id: string }>(col).map((row) => without(row, "updatedAt")).sort(byId)]));

let made = 0;
const answerRecords = (answer: GoalEndAnswer) => goalEndRecords(goal(), records(), answer, WORDS, () => `end-${++made}`);
const end = async (answer: GoalEndAnswer) => {
  const written = answerRecords(answer);
  await writeGoalMoney(U, "trip", written);
  return written;
};
/** One payment out of the goal, which goes on. */
const spend = async (answer: GoalSpendAnswer) => {
  const out = goalSpendRecords(goal(), records(), answer, WORDS, () => `pay-${++made}`);
  await writeGoalMoney(U, "trip", out);
  return out;
};
const reopen = () => reopenInvestmentGoal(U, "trip", goal().ended!);

/** The three lists as the app holds them, filled from the server, beside what the server has. */
function screenLists<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const lists = { investmentGoals: investmentKeys.goals(U), investmentContributions: investmentKeys.contributions(U), transactions: transactionKeys.all(U) };
  for (const [col, key] of Object.entries(lists)) client.setQueryData(key, rowsOf(col));
  const shown = (rows: (Data & { id: string })[]) => rows.map((row) => without(row, "updatedAt", "createdAt")).sort(byId);
  const onScreen = () => Object.fromEntries(Object.entries(lists).map(([col, key]) => [col, shown(client.getQueryData<(Data & { id: string })[]>(key)!)]));
  const onServer = () => Object.fromEntries(Object.entries(everything()).map(([col, rows]) => [col, shown(rows)]));
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { client, onScreen, onServer, ...renderHook(hook, { wrapper }) };
}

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
const limit = (month = at(1)) => lineMonthSpend({ categoryIds: ["travel"] }, records(), month).total;

// ─── The trip ────────────────────────────────────────────────────────────────
//
// 333,33 from Eurobank handed to Athanasia and 366,72 kept in Revolut = 700,05.
// The month: 2.000 of pay into Eurobank, flights 120,10 with Eurobank, the
// hotel 410,49 with Revolut — 530,59 spent.
//
//   Eurobank   2.000 − 333,33 − 120,10            = 1.546,57
//   Revolut                    − 410,49           =  −410,49   (366,72 of it set aside)
//   free       1.546,57 − 410,49 − 366,72         =   769,36

const BEFORE = { eurobank: 1546.57, revolut: -410.49, aside: 366.72, free: 769.36 };
const seedTrip = (recorded = true) => {
  goalDoc();
  tx("pay", 2000, at(1), "eurobank", { type: "income", categoryId: "salary" });
  tx("flights", 120.1, at(5), "eurobank");
  tx("hotel", 410.49, at(6), "revolut");
  move("d1", 333.33, at(3, NOV), "eurobank", { heldBy: "Athanasia" }, recorded);
  move("d2", 366.72, at(28, NOV), "revolut", {}, recorded);
};
const spent = (amount: number, accountId = "revolut"): GoalEndAnswer => ({ how: "spent", date: at(20), amount, accountId, categoryId: "travel" });
const written = (...ids: string[]): GoalEndAnswer => ({ how: "written", date: at(20), expenses: ids.map(one) });
const back: GoalEndAnswer = { how: "back", date: at(20) };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, DEC, 24, 12));
  fs.store.clear();
  fs.offline = false;
  made = 0;
});
afterEach(() => vi.useRealTimers());

/** Each ending of the trip, with what it leaves behind, by hand. */
const ENDINGS: { name: string; answer: () => GoalEndAnswer; cards: ReturnType<typeof money>; month: [number, number, number, number]; limit: number; deleted?: { undo: Record<string, number>; cards: ReturnType<typeof money> } }[] = [
  {
    // 650,40: Athanasia's 333,33 cancels on Eurobank, 317,07 leaves Revolut; 366,72 − 317,07 = 49,65 is free.
    // Revolut −410,49 − 317,07 = −727,56. Free 769,36 + 49,65 = 819,01. Out 530,59 + 650,40 = 1.180,99.
    name: "spent",
    answer: () => spent(650.4),
    cards: { eurobank: 1546.57, revolut: -727.56, aside: 0, free: 819.01 },
    month: [2000, 1180.99, 650.4, 1469.41],
    limit: 530.59,
  },
  {
    // The two expenses, 530,59, are the goal's. Athanasia paid the flights, 120,10, and 213,23 of the hotel:
    // Eurobank lost her 333,33 and nothing else, 2.000 − 333,33 = 1.666,67; Revolut the rest of the hotel,
    // 410,49 − 213,23 = 197,26. Free 1.666,67 − 197,26 = 1.469,41. The month's own spending is nothing: net 2.000.
    name: "written",
    answer: () => written("flights", "hotel"),
    cards: { eurobank: 1666.67, revolut: -197.26, aside: 0, free: 1469.41 },
    // Without the goal's records the hotel is all Revolut's again, and her money never left Eurobank.
    deleted: { undo: { eurobank: 213.23, revolut: -213.23 }, cards: { eurobank: 1879.9, revolut: -410.49, aside: 0, free: 1469.41 } },
    month: [2000, 530.59, 530.59, 2000],
    limit: 0,
  },
  {
    // Nothing spent: 333,33 is given back into Eurobank, 1.879,90; the month as it was.
    name: "back",
    answer: () => back,
    cards: { eurobank: 1879.9, revolut: -410.49, aside: 0, free: 1469.41 },
    month: [2000, 530.59, 0, 1469.41],
    limit: 530.59,
  },
];

describe.each(ENDINGS)("the trip ended: $name", ({ answer, cards, month, limit: charged, deleted = { undo: {}, cards } }) => {
  beforeEach(() => seedTrip());

  it("counts once on every screen, and opened again leaves not one record or cent changed", async () => {
    const before = everything();
    expect(money()).toEqual(BEFORE);
    expectMonth(at(1), [2000, 530.59, 0, 1469.41]);

    await end(answer());
    expect(money()).toEqual(cards);
    expectMonth(at(1), month);
    expect(limit()).toBe(charged);
    // November: 700,05 went into the goal, and still did.
    expectMonth(at(1, NOV), [0, 0, 0, 0]);
    expect(monthlyFlows(records(), at(1, NOV), at(30, NOV))[0].goals).toBe(700.05);
    // Read afresh, nothing is taken for an old pair.
    expect(pairOldGoalSpends(records())).toEqual(records());

    await reopen();
    expect(everything()).toEqual(before);
    expect(money()).toEqual(BEFORE);
    expect([goal().totalSaved, goal().status, limit()]).toEqual([700.05, "completed", 530.59]);
  });

  it("deleted after: the expenses stay whole, a card changes only as the dialog says, and nobody but you paid", async () => {
    await end(answer());
    const expenses = records().filter((r) => r.type === "expense").map((r) => [r.id, r.amount, r.accountId]);
    // What the dialog says the delete does to each card.
    const cards: MoneyAccount[] = ["eurobank", "revolut"].map((id, i) => ({ id, name: id, kind: "bank", main: i === 0 }));
    const [read] = readCheckIns([{ id: "c", at: at(1, 0).toISOString(), amounts: { eurobank: 0, revolut: 0 } }], cards, []);
    const said = goalDeletion("trip", cards, read, records());
    expect(Object.fromEntries(said.cards.filter((c) => c.before !== c.after).map((c) => [c.accountId, cents(c.after! - c.before!)]))).toEqual(deleted.undo);
    expect(said.spendable?.after).toBe(deleted.cards.free);
    await deleteInvestmentGoal(U, "trip");
    expect(records().filter((r) => r.type === "expense").map((r) => [r.id, r.amount, r.accountId])).toEqual(expenses);
    expect(records().filter((r) => r.goalId || r.fromGoalId || r.fromGoalAmount)).toEqual([]);
    expect([fs.table("investmentGoals").size, fs.table("investmentContributions").size]).toEqual([0, 0]);
    expect(money()).toEqual(deleted.cards);
    // Out as before; none of it from a goal: net 2.000 less what went out.
    expectMonth(at(1), [2000, month[1], 0, cents(2000 - month[1])]);
  });

  it("the screens' lists hold what the server holds — at once, and after opening it again", async () => {
    const { client, result, onScreen, onServer } = screenLists(() => ({ end: useGoalMoney(), reopen: useReopenGoal() }));
    const before = onServer();
    const ending = answerRecords(answer());

    // Refused: the screen goes back to what the server still has.
    fs.offline = true;
    await act(() => result.current.end.mutateAsync({ goalId: "trip", records: ending }).catch(() => undefined));
    expect(onServer()).toEqual(before);
    expect(onScreen()).toEqual(before);
    fs.offline = false;

    let optimistic: ReturnType<typeof onScreen> | undefined;
    const stop = client.getMutationCache().subscribe((event) => {
      if (event.mutation?.state.status === "pending" && event.mutation.state.context) optimistic ??= onScreen();
    });
    await act(() => result.current.end.mutateAsync({ goalId: "trip", records: ending }));
    stop();
    expect(onServer()).not.toEqual(before);
    expect(optimistic).toEqual(onServer());
    expect(onScreen()).toEqual(onServer());
    expect(money(client.getQueryData<Transaction[]>(transactionKeys.all(U)))).toEqual(cards);

    await act(() => result.current.reopen.mutateAsync({ goalId: "trip", ended: ending.ended }));
    expect(onServer()).toEqual(before);
    expect(onScreen()).toEqual(before);
    expect(money(client.getQueryData<Transaction[]>(transactionKeys.all(U)))).toEqual(BEFORE);
  });
});

describe("opened again after something changed in between", () => {
  it("one of its new expenses deleted: the batch is not refused, and all is as before", async () => {
    seedTrip();
    const before = everything();
    const { transactions } = await end(spent(650.4));
    const mine = transactions.find((r) => r.data.type === "expense" && r.data.accountId === "revolut")!;
    expect(mine.data.amount).toBe(317.07);
    await deleteTransaction(U, mine.id);
    // Revolut has its 317,07 again; the money is out of the goal, so it is free: 819,01 + 317,07 = 1.136,08.
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -410.49, aside: 0, free: 1136.08 });
    // Out 1.180,99 − 317,07 = 863,92, of it 333,33 the goal's.
    expectMonth(at(1), [2000, 863.92, 333.33, 1469.41]);
    // The withdrawal has no expense to stand behind: it is a row again.
    expect(oneRowPerMove(records()).filter((r) => r.paidExpenseId === mine.id).map((r) => r.amount)).toEqual([317.07]);
    expect(goalSpent(goal(), records())).toBe(333.33);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("one of its withdrawals deleted, record and all", async () => {
    seedTrip();
    const before = everything();
    await end(spent(650.4));
    const out = rowsOf<InvestmentContribution>("investmentContributions").find((c) => c.amount === 317.07)!;
    await deleteContribution(U, out);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("an expense it was tied to, deleted: it stays deleted, the goal has its money, and no card is off", async () => {
    seedTrip();
    await end(written("flights", "hotel"));
    await deleteTransaction(U, "hotel");
    expect(goalSpent(goal(), records())).toBe(120.1);
    await reopen();
    // As before without the 410,49: Revolut 0, free 769,36 + 410,49 = 1.179,85.
    expect(money()).toEqual({ eurobank: 1546.57, aside: 366.72, free: 1179.85 });
    expectMonth(at(1), [2000, 120.1, 0, 1879.9]);
    expect(goal().totalSaved).toBe(700.05);
    expect("fromGoalId" in one("flights")).toBe(false);
  });

  it("an expense it was tied to, corrected: the correction stays, the tie goes", async () => {
    seedTrip();
    await end(written("flights", "hotel"));
    await updateTransaction("hotel", { amount: 398.2 });
    // 120,10 + 398,20 = 518,30 spent; a goal never pays more of an expense than it is.
    expect(goalSpent(goal(), records())).toBe(518.3);
    expectMonth(at(1), [2000, 518.3, 518.3, 2000]);
    await reopen();
    // The hotel 12,29 cheaper: Revolut −398,20, free 769,36 + 12,29 = 781,65.
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -398.2, aside: 366.72, free: 781.65 });
    expectMonth(at(1), [2000, 518.3, 0, 1481.7]);
    expect(Object.keys(one("hotel")).filter((k) => k.startsWith("fromGoal"))).toEqual([]);
  });

  it("what the goal had paid before it was ended is still the goal's", async () => {
    // 90,55 of Revolut's 366,72 went to a museum in the first days: 609,50 left to end.
    seedTrip();
    tx("museum", 90.55, at(10), "revolut", { fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 90.55 });
    move("w0", 90.55, at(10), "revolut", { contributionType: "withdrawal", paidExpenseId: "museum" });
    const before = everything();
    const { ended, contributions } = await end(spent(609.5));
    expect([ended.saved, cents(contributions.reduce((s, c) => s + c.data.amount, 0))]).toEqual([609.5, 609.5]);
    // Out 530,59 + 90,55 + 609,50 = 1.230,64; the goal's 90,55 + 609,50 = 700,05.
    expectMonth(at(1), [2000, 1230.64, 700.05, 1469.41]);
    await reopen();
    expect(everything()).toEqual(before);
    expect(one("museum").fromGoalAmount).toBe(90.55);
  });

  it("ended, opened and ended another way: only the last ending counts", async () => {
    seedTrip();
    await end(spent(650.4));
    await reopen();
    await end(back);
    expect(money()).toEqual({ eurobank: 1879.9, revolut: -410.49, aside: 0, free: 1469.41 });
    expect(fs.table("investmentContributions").size).toBe(4);
  });
});

describe("money with no record in Transactions", () => {
  // Nothing was ever set aside there, so the 700,05 is still in what is free:
  // Eurobank 2.000 − 120,10 = 1.879,90, Revolut −410,49, free 1.469,41.
  const UNRECORDED = { eurobank: 1879.9, revolut: -410.49, aside: 0, free: 1469.41 };
  beforeEach(() => seedTrip(false));

  it("spent: an ordinary expense, found again and taken back when it opens", async () => {
    const before = everything();
    expect(money()).toEqual(UNRECORDED);
    const { transactions } = await end(spent(650.4));
    // One expense and no withdrawal: Revolut −410,49 − 650,40 = −1.060,89; all of it the month's own.
    expect(transactions.map((r) => [r.data.type, r.data.amount, r.data.fromGoalId])).toEqual([["expense", 650.4, undefined]]);
    expect(money()).toEqual({ eurobank: 1879.9, revolut: -1060.89, aside: 0, free: 819.01 });
    expectMonth(at(1), [2000, 1180.99, 0, 819.01]);
    expect(goal().totalSaved).toBe(0);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("spent, its expense deleted since: it still opens", async () => {
    const before = everything();
    const { transactions } = await end(spent(650.4));
    await deleteTransaction(U, transactions[0].id);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("back: only the goal is emptied", async () => {
    const before = everything();
    await end(back);
    expect(money()).toEqual(UNRECORDED);
    expect(goal().totalSaved).toBe(0);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("already written: what was spent is what the two expenses say, 530,59", async () => {
    const { ended } = await end(written("flights", "hotel"));
    expect(money()).toEqual(UNRECORDED);
    expect(ended.spent).toBe(530.59);
    expect(goalSpent({ id: "trip", ended }, records())).toBe(530.59);
  });
});

describe("several expenses already written, together more than the goal", () => {
  beforeEach(() => {
    // 300,05 kept in Revolut.
    goalDoc({ targetAmount: 300.05 });
    move("d1", 300.05, at(2), "revolut");
  });

  it("tied up to what the goal had, to the cent, and the rest is the month's own", async () => {
    // 199,99 whole, then 100,06 of 250,50. Out 450,49, net −150,44, and that much off the limit.
    tx("a", 199.99, at(5), "revolut");
    tx("b", 250.5, at(6), "eurobank");
    const before = everything();
    const { ended } = await end(written("a", "b"));
    expect([one("a").fromGoalAmount, one("b").fromGoalAmount]).toEqual([199.99, 100.06]);
    expectMonth(at(1), [0, 450.49, 300.05, -150.44]);
    expect(limit()).toBe(150.44);
    expect(money()).toEqual({ revolut: -199.99, eurobank: -250.5, aside: 0, free: -450.49 });
    // Two rows in the list, no withdrawal beside them.
    expect(oneRowPerMove(records()).filter((r) => r.contributionType !== "deposit").map((r) => r.id)).toEqual(["a", "b"]);
    expect([ended.spent, goalSpent({ id: "trip", ended }, records())]).toEqual([450.49, 450.49]);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("one the goal had nothing left for is still part of what was spent", async () => {
    // 310 takes all 300,05; the 80 gets nothing. Spent on the trip: 390.
    tx("a", 310, at(5), "revolut");
    tx("b", 80, at(6), "revolut");
    const { ended } = await end(written("a", "b"));
    expectMonth(at(1), [0, 390, 300.05, -89.95]);
    expect(ended.spent).toBe(390);
    expect(goalSpent({ id: "trip", ended }, records())).toBe(390);
  });
});

describe("the hotel written on another card than the one the money was handed from", () => {
  // 500 of Eurobank handed to Athanasia, who paid the hotel with it; the hotel was written on Revolut.
  // What really happened: Eurobank −500, Revolut nothing. In all −500.
  beforeEach(() => {
    goalDoc({ targetAmount: 500 });
    move("d1", 500, at(2), "eurobank", { heldBy: "Athanasia" });
    tx("hotel", 500, at(5), "revolut");
  });

  it("she paid it: Eurobank is down by it, Revolut by nothing", async () => {
    // Until it is ended the same 500 is counted twice.
    expect(money()).toEqual({ eurobank: -500, revolut: -500, aside: 0, free: -1000 });
    const before = everything();
    await end(written("hotel"));
    expect(money()).toEqual({ eurobank: -500, aside: 0, free: -500 });
    expectMonth(at(1), [0, 500, 500, 0]);
    expect(one("hotel").accountId).toBe("revolut");
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("Revolut paid it: her 500 comes back into Eurobank, on the day this is said", async () => {
    const { transactions } = await end({ how: "written", date: at(20), expenses: [one("hotel")], byCard: ["hotel"] });
    expect(money()).toEqual({ revolut: -500, aside: 0, free: -500 });
    expect(transactions.map((r) => [r.data.accountId, r.data.date])).toEqual([["eurobank", at(20)]]);
  });

  it("dearer than what she held: Revolut paid the rest", async () => {
    tx("hotel", 740.55, at(5), "revolut");
    await end(written("hotel"));
    // 740,55 − 500 = 240,55.
    expect(money()).toEqual({ eurobank: -500, revolut: -240.55, aside: 0, free: -740.55 });
    expectMonth(at(1), [0, 740.55, 500, -240.55]);
  });

  it("two expenses, one hers and one the card's: hers takes the money she held", async () => {
    tx("hotel", 300.3, at(5), "revolut");
    tx("dinner", 199.7, at(6), "revolut");
    await end({ how: "written", date: at(20), expenses: [one("dinner"), one("hotel")], byCard: ["dinner"] });
    // She paid 300,30 and gives 199,70 back: Eurobank −500 + 199,70 = −300,30; Revolut the dinner.
    expect(money()).toEqual({ eurobank: -300.3, revolut: -199.7, aside: 0, free: -500 });
    expect([one("hotel").fromGoalAmount, one("dinner").fromGoalAmount]).toEqual([300.3, 199.7]);
  });
});

describe("partly paid by someone else", () => {
  // 150,25 of the user's own, 549,80 Nikos paid in November, written then as an expense with no card.
  beforeEach(() => {
    goalDoc();
    move("d1", 150.25, at(28, NOV), "revolut");
    contribute("c-nikos", 549.8, at(10, NOV), { coveredBy: "Nikos", debtId: "debt" });
    tx("covered", 549.8, at(10, NOV), undefined, { notes: "Paid by: Nikos" });
  });

  it("only the user's 150,25 comes out; the goal still reads 700,05, and opens as it was", async () => {
    const before = everything();
    expect([goal().status, goal().totalSaved, goal().totalCovered]).toEqual(["completed", 700.05, 549.8]);
    const { ended, contributions } = await end(spent(150.25));
    expect([ended.saved, contributions.map((c) => c.data.amount)]).toEqual([150.25, [150.25]]);
    // 549,80 of his stays in it, and 150,25 had been there.
    expect([goal().totalSaved, goalHeadline(goal())]).toEqual([549.8, { saved: 700.05, target: 700.05, pct: 100 }]);
    expectMonth(at(1, NOV), [0, 549.8, 0, -549.8]);
    expectMonth(at(1), [0, 150.25, 150.25, 0]);
    expect(money()).toEqual({ none: -549.8, revolut: -150.25, aside: 0, free: -700.05 });
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("back: 150,25 is free, his is not; deleted after, what he paid stays spent", async () => {
    await end(back);
    expect(money()).toEqual({ none: -549.8, aside: 0, free: -549.8 });
    await deleteInvestmentGoal(U, "trip");
    expect(records().map((r) => [r.id, r.amount])).toEqual([["covered", 549.8]]);
  });
});

describe("filled in one month, ended in the next", () => {
  // 1.000 of pay on 30/11, 400,40 of it set aside that day.
  beforeEach(() => {
    goalDoc({ targetAmount: 400.4 });
    tx("pay", 1000, at(30, NOV), "eurobank", { type: "income", categoryId: "salary" });
    move("d1", 400.4, at(30, NOV), "eurobank");
  });
  const flows = () => monthlyFlows(records(), at(1, NOV), at(31)).map((f) => [f.key, f.income, f.expenses, f.goals, f.fromGoals, f.net, f.kept]);

  it("spent on 1/12: December's spending, and it costs December nothing", async () => {
    await end({ how: "spent", date: at(1), amount: 400.4, accountId: "eurobank", categoryId: "travel" });
    expect(flows()).toEqual([
      ["2026-11", 1000, 0, 400.4, 0, 1000, 599.6],
      ["2026-12", 0, 400.4, 0, 400.4, 0, 0],
    ]);
    expectMonth(at(1, NOV), [1000, 0, 0, 1000]);
    expectMonth(at(1), [0, 400.4, 400.4, 0]);
    expect([limit(at(1, NOV)), limit(at(1))]).toEqual([0, 0]);
    // The category's chart: 0 in November, 400,40 in December.
    const trend = categoryTrend(records(), monthlyFlows(records(), at(1, NOV), at(31)));
    expect(trend.rows.map((r) => r.totals)).toEqual([{ travel: 0 }, { travel: 400.4 }]);
    // December alone, three ways: 400,40 out of the goal, 400,40 spent.
    const december = records().filter((r) => (r.date as Date) >= at(1));
    expect([cents(calculateMoneyLeft(december)), spendingWaterfall(december).at(-1)!.balance]).toEqual([0, 0]);
    expect(money()).toEqual({ eurobank: 599.6, aside: 0, free: 599.6 });
  });

  it("back on 1/12: neither in nor out in December, and no saving either", async () => {
    await end({ how: "back", date: at(1) });
    expect(flows()[1]).toEqual(["2026-12", 0, 0, 0, 0, 0, 0]);
    expectMonth(at(1), [0, 0, 0, 0]);
    expect(money()).toEqual({ eurobank: 1000, aside: 0, free: 1000 });
  });

  it("written in November, said so in December: November's spending, paid by the goal", async () => {
    tx("hotel", 350.15, at(30, NOV), "eurobank");
    await end({ how: "written", date: at(1), expenses: [one("hotel")] });
    // Net 1.000 − 350,15 + 350,15; December has nothing in, out or from a goal: the 350,15 left it in November.
    // Left at the end of November: 1.000 − 350,15 − the 50,25 still in the goal = 599,60; December frees the 50,25.
    const left = (from: Date, to: Date) => cents(calculateMoneyLeft(records().filter((r) => (r.date as Date) >= from && (r.date as Date) < to)));
    expect([left(at(1, NOV), at(1)), left(at(1), at(1, 0, 2027))]).toEqual([599.6, 50.25]);
    expectMonth(at(1, NOV), [1000, 350.15, 350.15, 1000]);
    expectMonth(at(1), [0, 0, 0, 0]);
    expect(limit(at(1, NOV))).toBe(0);
    // 1.000 − 350,15 = 649,85; the 50,25 left over is part of it.
    expect(money()).toEqual({ eurobank: 649.85, aside: 0, free: 649.85 });
    // Over the two months what is left is that same 649,85.
    expect([cents(calculateMoneyLeft(records())), spendingWaterfall(records()).at(-1)!.balance]).toEqual([649.85, 649.85]);
  });
});

describe("the planner and the goals' tiles", () => {
  it("a goal called done early asks for nothing more; opened again it asks for the rest", async () => {
    // 700,05 of 1.000,05 by the end of February: 300 left, over December, January and February.
    seedTrip();
    goalDoc({ targetAmount: 1000.05, deadline: at(28, 1, 2027) });
    const asked = () => {
      const plan = buildPlan({ bills: [], goals: [goal()], openingBalance: 5000, horizon: 3, now: new Date() });
      return cents(plan.events.filter((e) => e.kind === "goal").reduce((s, e) => s + Math.abs(e.amount), 0));
    };
    const tiles = () => goalsSummary([goal()]);
    expect([asked(), tiles().saved, tiles().remaining, tiles().monthly]).toEqual([300, 700.05, 300, 100]);
    await end(spent(650.4));
    expect([asked(), tiles().saved, tiles().remaining, tiles().monthly, tiles().completed]).toEqual([0, 0, 0, 0, 1]);
    expect(goalHeadline(goal()).saved).toBe(700.05);
    await reopen();
    expect([asked(), tiles().saved, tiles().remaining, tiles().monthly]).toEqual([300, 700.05, 300, 100]);
  });
});

describe("the banks were read before the goal was ended", () => {
  const accounts: MoneyAccount[] = [
    { id: "eurobank", name: "Eurobank", kind: "bank", main: true } as MoneyAccount,
    { id: "revolut", name: "Revolut", kind: "bank" } as MoneyAccount,
  ];
  /** On 15/12 the two banks held 3.000 and 500. */
  const banksNow = () => projectedTotal(readCheckIns([{ id: "r", at: at(15).toISOString(), amounts: { eurobank: 3000, revolut: 500 } }], accounts, records())[0], records());

  it("the banks are expected to be down by what left them since: 317,07, not what Athanasia held", async () => {
    seedTrip();
    expect(banksNow()).toBe(3500);
    await end(spent(650.4));
    expect(banksNow()).toBe(3182.93);
    await reopen();
    expect(banksNow()).toBe(3500);
    await end(back);
    // She gives 333,33 back.
    expect(banksNow()).toBe(3833.33);
  });

  // 500 of Eurobank handed over on 2/12 and the hotel written on Eurobank too: read on 15/12, the bank had lost it once.
  const handed = (hotelDay = at(5), more: Partial<Transaction> = {}) => {
    goalDoc({ targetAmount: 500 });
    move("d1", 500, at(2), "eurobank", { heldBy: "Athanasia" });
    tx("hotel", 500, hotelDay, "eurobank", more);
  };
  const endRead = async (answer: GoalEndAnswer) => writeGoalMoney(U, "trip", goalEndRecords(goal(), records(), answer, WORDS, () => `end-${++made}`, at(15)));

  it("an expense already written, before the reading: the reading holds it all, and stays", async () => {
    handed();
    await endRead(written("hotel"));
    expect(banksNow()).toBe(3500);
  });

  it("written on the reading's own day, before it: the same", async () => {
    handed(at(15), { createdAt: new Date(2026, DEC, 14, 23) });
    await endRead(written("hotel"));
    expect(banksNow()).toBe(3500);
  });

  it("written on the reading's own day, after it: neither is in the reading, and they cancel", async () => {
    handed(at(15), { createdAt: new Date(2026, DEC, 15, 18) });
    expect(banksNow()).toBe(3000);
    await endRead(written("hotel"));
    expect(banksNow()).toBe(3500);
  });
});

describe("an expense older than the money", () => {
  it("the goal pays it the day it had enough, and never holds less than nothing", async () => {
    // 300 on 2/12, 200,10 on 10/12; the hotel, 400,05, was paid on 5/12.
    goalDoc({ targetAmount: 500.1 });
    move("d1", 300, at(2), "revolut");
    move("d2", 200.1, at(10), "revolut");
    tx("hotel", 400.05, at(5), "revolut");
    const { transactions } = await end(written("hotel"));
    expect(transactions.map((r) => [r.data.amount, startOfDay(r.data.date)])).toEqual([
      [400.05, at(10)],
      [100.05, at(20)],
    ]);
    const heldOn = (d: number) => goalHeldTotal(records().filter((r) => (r.date as Date) <= at(d)));
    expect([2, 5, 10, 20].map(heldOn)).toEqual([300, 300, 100.05, 0]);
  });

  it("an expense dated ahead: the money leaves today, not on a day to come", async () => {
    goalDoc({ targetAmount: 500 });
    move("d1", 500, at(2), "revolut");
    tx("hotel", 500, at(28), "revolut");
    const { transactions } = await end(written("hotel"));
    expect(transactions.map((r) => r.data.date)).toEqual([at(20)]);
  });
});

// ─── Spent bit by bit ────────────────────────────────────────────────────────
//
// The same trip, 700,05 put together, paid for one expense at a time:
//
//   hostel 200,10, Revolut      kept 366,72 − 200,10 = 166,62.  Revolut −410,49 − 200,10 = −610,59. Free as before.
//   museum 100, Athanasia       she holds 333,33 − 100 = 233,33. Eurobank had lost it already: no card moves.
//   dinner 250, Revolut         only 166,62 is kept: 83,38 is the user's own. Revolut −860,59, nothing set aside,
//                               free 769,36 − 83,38 = 685,98.
//
//   The goal paid 200,10 + 100 + 166,62 = 466,72 and has 700,05 − 466,72 = 233,33: hers.

const pays = (description: string, amount: number, more: { accountId?: string; holder?: string } = { accountId: "revolut" }, on = at(21)): GoalSpendAnswer => ({ how: "spent", date: on, amount, description, categoryId: "travel", ...more });
const hostel = pays("hostel", 200.1);
const museum = pays("museum", 100, { holder: "Athanasia" });
const dinner = pays("dinner", 250);
const deleteExpense = (id: string) => deleteTransaction(U, id, undefined, { goalId: "trip", withdrawalId: tieToWrite(pairOldGoalSpends(records()), id)?.withdrawalId });
const named = (description: string) => records().find((r) => r.type === "expense" && r.description === description)!;
/** Out of what was put together: what is in the goal, what its records say was spent, and what is still in it. */
const inGoal = () => ({ collected: collected(goal()), left: goal().totalSaved, spent: goalSpent(goal(), records()), status: goal().status });

describe("the trip spent bit by bit", () => {
  beforeEach(() => seedTrip());

  it("each expense counts once on every screen, and what was put together never drops", async () => {
    await spend(hostel);
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -610.59, aside: 166.62, free: 769.36 });
    // Out 530,59 + 200,10 = 730,69, of it 200,10 the goal's: net 2.000 − 530,59.
    expectMonth(at(1), [2000, 730.69, 200.1, 1469.41]);
    expect(inGoal()).toEqual({ collected: 700.05, left: 499.95, spent: 200.1, status: "completed" });

    await spend(museum);
    expect(named("museum").accountId).toBe("eurobank");
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -610.59, aside: 166.62, free: 769.36 });
    expectMonth(at(1), [2000, 830.69, 300.1, 1469.41]);
    expect(inGoal()).toEqual({ collected: 700.05, left: 399.95, spent: 300.1, status: "completed" });

    await spend(dinner);
    expect(named("dinner")).toMatchObject({ amount: 250, fromGoalAmount: 166.62 });
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -860.59, aside: 0, free: 685.98 });
    expectMonth(at(1), [2000, 1080.69, 466.72, 1386.03]);
    // The dinner whole: 200,10 + 100 + 250.
    expect(inGoal()).toEqual({ collected: 700.05, left: 233.33, spent: 550.1, status: "completed" });
    // The user's own spending on the limit: the month's 530,59 and 83,38 of the dinner.
    expect(limit()).toBe(613.97);
    expect(goalHeadline(goal())).toMatchObject({ saved: 700.05, pct: 100 });
  });

  it("over: what is left is given back, less was spent than saved — and opened again nothing is lost", async () => {
    for (const answer of [hostel, museum, dinner]) await spend(answer);
    const before = everything();
    const { ended } = await end({ how: "done", date: at(22) });
    // 233,33 back into Eurobank, 1.779,90, and free: 685,98 + 233,33.
    expect(money()).toEqual({ eurobank: 1779.9, revolut: -860.59, aside: 0, free: 919.31 });
    expectMonth(at(1), [2000, 1080.69, 466.72, 1386.03]);
    expect(ended).toMatchObject({ how: "spent", saved: 233.33, spent: 0 });
    expect([goal().totalSaved, goalHeadline(goal()).saved, goalSpent(goal(), records())]).toEqual([0, 700.05, 550.1]);
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("spent to the last cent: it closes with nothing to write, and opens again", async () => {
    await spend(pays("hostel", 366.72));
    await spend(pays("museum", 333.33, { holder: "Athanasia" }));
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -777.21, aside: 0, free: 769.36 });
    expect(inGoal()).toEqual({ collected: 700.05, left: 0, spent: 700.05, status: "completed" });
    const before = everything();
    const { contributions, transactions, ended } = await end({ how: "done", date: at(22) });
    expect([contributions, transactions, ended.saved]).toEqual([[], [], 0]);
    expect(goalHeadline(goal())).toMatchObject({ saved: 700.05, pct: 100 });
    await reopen();
    expect(everything()).toEqual(before);
  });

  it("with nothing left in it, one more is all the user's, and is still the trip's", async () => {
    await spend(pays("hostel", 366.72));
    await spend(pays("museum", 333.33, { holder: "Athanasia" }));
    await spend(pays("taxi", 12.4));
    expect(named("taxi")).toMatchObject({ fromGoalId: "trip", fromGoalAmount: 0 });
    expect(goalExpenses(goal(), records()).map((r) => r.description).sort()).toEqual(["hostel", "museum", "taxi"]);
    expect([goal().totalSaved, goalSpent(goal(), records()), money().free]).toEqual([0, 712.45, 756.96]);
    expectMonth(at(1), [2000, 1243.04, 700.05, 1457.01]);
  });

  it("expenses already written: whose money paid is what they still hold", async () => {
    // Athanasia paid the flights: Eurobank lost her 333,33 already, so its 120,10 come back. She holds 213,23.
    await spend({ how: "written", date: at(20), expenses: [one("flights")] });
    expect(money()).toEqual({ eurobank: 1666.67, revolut: -410.49, aside: 366.72, free: 889.46 });
    expect(goalSpendRecords(goal(), records(), pays("x", 500, { holder: "Athanasia" }), WORDS, () => "x").contributions[0].data.amount).toBe(213.23);
    // Revolut paid the hotel, 410,49: the 366,72 it kept, and 43,77 the user's own. Hers is not touched.
    await spend({ how: "written", date: at(20), expenses: [one("hotel")], byCard: ["hotel"] });
    expect(one("hotel").fromGoalAmount).toBe(366.72);
    expect(money()).toEqual({ eurobank: 1666.67, revolut: -410.49, aside: 0, free: 1256.18 });
    expect(goal().totalSaved).toBe(213.23);
  });

  it("not full yet: how far it has come does not go back", async () => {
    goalDoc({ targetAmount: 1000 });
    await spend(hostel);
    // 700,05 of 1.000 put together, 299,95 to go — not 499,95 of it.
    expect([goal().percentageReached, goal().remaining, goal().status === "completed"]).toEqual([70.005, 299.95, false]);
  });
});

describe("a payment for one of its parts", () => {
  const PARTS = [
    { id: "stay", label: "Stay", min: 150, max: 250 },
    { id: "food", label: "Food", min: 200, max: 450.05 },
  ];
  beforeEach(() => {
    seedTrip();
    goalDoc({ parts: PARTS });
  });
  const paidOf = () => payParts(goal().parts!, goalExpenses(goal(), records()));

  it("moves the same money as one for no part, and says which part it was", async () => {
    await spend({ ...hostel, part: "stay" });
    expect(money()).toEqual({ eurobank: 1546.57, revolut: -610.59, aside: 166.62, free: 769.36 });
    expectMonth(at(1), [2000, 730.69, 200.1, 1469.41]);
    expect(records().filter((r) => r.goalPartId).map((r) => [r.type, r.description, r.goalPartId])).toEqual([["expense", "hostel", "stay"]]);
    expect(paidOf().rows.map((r) => [r.paid, r.done])).toEqual([[200.1, false], [0, false]]);
  });

  it("the ✓ is written with it, on that part alone", async () => {
    await writeGoalMoney(U, "trip", { ...goalSpendRecords(goal(), records(), { ...hostel, part: "stay" }, WORDS, () => `pay-${++made}`), parts: withPartDone(PARTS, "stay", true) });
    expect(goal().parts).toEqual([{ ...PARTS[0], done: true }, PARTS[1]]);
    // 700,05 put together less 200,10: 499,95 left, for up to 450,05 of food.
    expect([goal().totalSaved, stillToPay(paidOf().rows)]).toEqual([499.95, 450.05]);
  });

  it("an expense the goal had paid already only takes the part's name: no money moves twice", async () => {
    await spend(hostel);
    const [before, month] = [money(), screens(at(1))];
    const saved = goal().totalSaved;
    const out = await spend({ how: "written", date: at(22), expenses: [named("hostel")], part: "stay", counted: [named("hostel").id] });
    expect([out.contributions, out.transactions]).toEqual([[], []]);
    expect([money(), screens(at(1)), goal().totalSaved]).toEqual([before, month, saved]);
    expect(named("hostel")).toMatchObject({ goalPartId: "stay", fromGoalId: "trip", fromGoalAmount: 200.1 });
  });

  it("offers the goal's own expenses that are of no part yet, and only to a part", async () => {
    await spend(hostel);
    await spend({ ...museum, part: "food" });
    const offered = (goalId?: string) => payableExpenses(records(), () => false, goalId ? (r) => r.fromGoalId === goalId && !r.goalPartId : undefined).map((r) => r.description).sort();
    expect(offered()).toEqual(["flights", "hotel"]);
    expect(offered("trip")).toEqual(["flights", "hostel", "hotel"]);
    expect(offered("another")).toEqual(["flights", "hotel"]);
  });

  it("deleted, its money is back in the goal and the part is not paid", async () => {
    const before = money();
    await spend({ ...hostel, part: "stay" });
    await deleteExpense(named("hostel").id);
    expect(money()).toEqual(before);
    expect(paidOf()).toMatchObject({ rows: [{ paid: 0 }, { paid: 0 }], other: 0 });
  });

  it("the goal deleted, the expense stays and names no part", async () => {
    await spend({ ...hostel, part: "stay" });
    await deleteInvestmentGoal(U, "trip");
    expect(named("hostel").amount).toBe(200.1);
    expect(records().filter((r) => r.goalPartId || r.fromGoalId)).toEqual([]);
  });
});

describe("an expense the goal paid, deleted while the goal goes on", () => {
  beforeEach(() => seedTrip());

  it.each([
    ["from a card", hostel],
    ["by who held the money", museum],
    ["more than the goal had on that card", pays("feast", 500)],
  ])("a new one, paid %s: everything is as it was before it, to the cent", async (_, answer) => {
    await spend(pays("ticket", 50.05));
    const before = everything();
    const cards = money();
    await spend(answer);
    expect(everything()).not.toEqual(before);
    const { contributionIds, transactionIds } = await deleteExpense(named((answer as { description: string }).description).id);
    expect([contributionIds.length, transactionIds.length]).toEqual([1, 1]);
    expect(everything()).toEqual(before);
    expect(money()).toEqual(cards);
  });

  it("one paid out of two hands: both parts go back, and the card has the whole expense again", async () => {
    await spend({ how: "written", date: at(20), expenses: [one("hotel")] });
    // Athanasia's 333,33 and 77,16 of Revolut's own.
    expect([one("hotel").fromGoalAmount, goal().totalSaved]).toEqual([410.49, 289.56]);
    const { contributionIds } = await deleteExpense("hotel");
    expect(contributionIds).toHaveLength(2);
    // As if the hotel had never been: Revolut −410,49 + 410,49.
    expect(money()).toEqual({ eurobank: 1546.57, aside: 366.72, free: 1179.85 });
    expect(inGoal()).toEqual({ collected: 700.05, left: 700.05, spent: 0, status: "completed" });
    expectMonth(at(1), [2000, 120.1, 0, 1879.9]);
  });

  it("the goal closed since: the money is free, as before", async () => {
    await spend(hostel);
    await end({ how: "done", date: at(22) });
    const contributions = rowsOf("investmentContributions").length;
    const { free } = money();
    expect(await deleteExpense(named("hostel").id)).toEqual({ contributionIds: [], transactionIds: [] });
    expect(rowsOf("investmentContributions")).toHaveLength(contributions);
    expect(money().free).toBe(cents(free + 200.1));
    expect(goal().totalSaved).toBe(0);
  });

  it("the goal gone: only the expense is", async () => {
    await spend(hostel);
    const { id } = named("hostel");
    await deleteInvestmentGoal(U, "trip");
    await deleteTransaction(U, id, undefined, { goalId: "trip" });
    expect(records().map((r) => r.id).sort()).toEqual(["flights", "hotel", "pay"]);
  });

  it.each([
    ["tied only as it is read", undefined],
    ["tied since by a change to its words", "ferry"],
  ])("an old pair, %s: its withdrawal is found by its figures", async (_, paidExpenseId) => {
    const before = { ...everything() };
    const cards = money();
    tx("ferry", 60.6, at(8), "revolut", { notes: WORDS.fromGoal, ...(paidExpenseId ? { fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 60.6 } : {}) });
    move("w", 60.6, at(8), "revolut", { contributionType: "withdrawal", paidExpenseId });
    // Before the two named each other, the contribution never named the expense.
    contribute("c-w", 60.6, at(8), { contributionType: "withdrawal", accountId: "revolut", heldBy: undefined, paidExpenseId: undefined });
    contribute("c-other", 60.6, at(9), { contributionType: "withdrawal", accountId: "revolut" });
    expect(await deleteExpense("ferry")).toEqual({ contributionIds: ["c-w"], transactionIds: ["w"] });
    fs.table("investmentContributions").delete("c-other");
    expect(everything()).toEqual(before);
    expect(money()).toEqual(cards);
  });

  it("a withdrawal whose contribution is not there stays: the goal would get nothing back by it", async () => {
    await spend(hostel);
    fs.table("investmentContributions").delete(rowsOf<InvestmentContribution>("investmentContributions").find((c) => c.paidExpenseId)!.id);
    expect(await deleteExpense(named("hostel").id)).toEqual({ contributionIds: [], transactionIds: [] });
    expect(records().filter((r) => r.contributionType === "withdrawal")).toHaveLength(1);
  });

  it("the lists on screen hold what the server holds, at once and after — and are put back when it is refused", async () => {
    await spend(hostel);
    const { client, result, onScreen, onServer } = screenLists(() => useDeleteTransaction());
    const before = onServer();
    const row = named("hostel");

    fs.offline = true;
    await act(() => result.current.mutateAsync(row).catch(() => undefined));
    expect(onServer()).toEqual(before);
    expect(onScreen()).toEqual(before);
    fs.offline = false;

    let hidden: string[] | undefined;
    const stop = client.getMutationCache().subscribe((event) => {
      if (event.mutation?.state.status === "pending" && event.mutation.state.context) hidden ??= onScreen().transactions.map((r) => r.id);
    });
    await act(() => result.current.mutateAsync({ ...row }));
    stop();
    expect(onServer()).not.toEqual(before);
    expect(hidden).toEqual(onServer().transactions.map((r) => r.id));
    expect(onScreen()).toEqual(onServer());
    expect(money(client.getQueryData<Transaction[]>(transactionKeys.all(U)))).toEqual(BEFORE);
  });
});

// ─── The trip is off ─────────────────────────────────────────────────────────
//
// 800 kept in Revolut; the hotel, 180, paid out of it on 6 December. Cancelled: 100 back on the 15th.
//
//   Revolut   800,00 of pay − 180 + 100        = 720
//   lost      180 − 100                        =  80

describe("the trip is off, and some of what it had paid came back", () => {
  beforeEach(() => {
    goalDoc({ targetAmount: 1200 });
    tx("pay", 800, at(1), "revolut", { type: "income", categoryId: "salary" });
    move("d1", 800, at(2), "revolut");
    tx("hotel", 180, at(6), "revolut", { fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 180 });
    move("w1", 180, at(6), "revolut", { contributionType: "withdrawal", paidExpenseId: "hotel" });
  });
  const contributions = () => rowsOf<InvestmentContribution>("investmentContributions");
  const refundOf = (back: number, goalGoes = false) => refundRecords(goal(), records(), { date: at(15), returned: { hotel: back } }, { label: "Back", cardFor: (id) => id, newId: () => `re-${++made}`, ...(goalGoes ? {} : { contributions: contributions() }) });
  const close = (back: number) => {
    const refund = refundOf(back);
    const stats = computeGoalStats(goal(), countedContributions(contributionsWithRefund(contributions(), refund)));
    return { ...goalEndRecords(stats, withRefund(records(), refund), { how: "back", date: at(20) }, WORDS, () => `end-${++made}`), refund };
  };

  it("closed: the rest is free, 80 stays spent, and the goal reads as one that did not happen", async () => {
    expect(money()).toEqual({ revolut: 620, aside: 620, free: 0 });
    await writeGoalMoney(U, "trip", close(100));
    expect(money()).toEqual({ revolut: 720, aside: 0, free: 720 });
    expectMonth(at(1), [800, 80, 80, 800]);
    expect(goal()).toMatchObject({ totalSaved: 0, spentSoFar: 80, ended: { how: "back", saved: 720 } });
    expect(goalSpent(goal(), records())).toBe(80);
    expect(pairOldGoalSpends(records())).toEqual(records());
  });

  it("opened again: it has what came back inside, and paid only the 80", async () => {
    await writeGoalMoney(U, "trip", close(100));
    await reopen();
    expect(goal()).toMatchObject({ totalSaved: 720, spentSoFar: 80 });
    expect(money()).toEqual({ revolut: 720, aside: 720, free: 0 });
    // The rest of the hotel deleted: its 80 goes back in the goal too.
    await deleteTransaction(U, "hotel", undefined, { goalId: "trip" });
    expect(goal().totalSaved).toBe(800);
    expect(money()).toEqual({ revolut: 800, aside: 800, free: 0 });
  });

  it("all of it back: no expense is left, closed or deleted", async () => {
    await writeGoalMoney(U, "trip", close(180));
    expect(money()).toEqual({ revolut: 800, aside: 0, free: 800 });
    expectMonth(at(1), [800, 0, 0, 800]);
    await deleteInvestmentGoal(U, "trip");
    expect(money()).toEqual({ revolut: 800, aside: 0, free: 800 });
    expectMonth(at(1), [800, 0, 0, 800]);
  });

  it.each([[100, 80, 720], [180, 0, 800]])("deleted with %s back: %s stays spent, by nobody but you", async (back, out, holds) => {
    await deleteInvestmentGoal(U, "trip", [], refundOf(back, true));
    expect(money()).toEqual({ revolut: holds, aside: 0, free: holds });
    expectMonth(at(1), [800, out, 0, holds]);
    expect(records().filter((r) => r.goalId || r.fromGoalId)).toEqual([]);
    expect(contributions()).toEqual([]);
  });

  it("the expense deleted meanwhile on another device: nothing is deleted and no money appears", async () => {
    const refund = refundOf(100, true);
    fs.table("transactions").delete("hotel");
    const before = everything();
    await expect(deleteInvestmentGoal(U, "trip", [], refund)).rejects.toThrow();
    expect(everything()).toEqual(before);
  });

  it("back on a day still to come is refused, closing or deleting", async () => {
    const later = refundRecords(goal(), records(), { date: at(28), returned: { hotel: 100 } }, { label: "Back", cardFor: (id) => id, newId: () => `re-${++made}` });
    const before = everything();
    await expect(deleteInvestmentGoal(U, "trip", [], later)).rejects.toThrow();
    await expect(writeGoalMoney(U, "trip", { ...close(0), refund: later })).rejects.toThrow();
    expect(everything()).toEqual(before);
  });

  it("the screens' lists hold what the server holds, closed and deleted", async () => {
    const closing = screenLists(() => useGoalMoney());
    await act(() => closing.result.current.mutateAsync({ goalId: "trip", records: close(100) }));
    expect(closing.onScreen()).toEqual(closing.onServer());
    await reopen();
    const deleting = screenLists(() => useDeleteGoal());
    // A second refund, of what was left of the hotel.
    await act(() => deleting.result.current.mutateAsync({ goalId: "trip", refund: refundRecords(goal(), records(), { date: at(16), returned: { hotel: 30 } }, { label: "Back", cardFor: (id) => id, newId: () => `re-${++made}` }) }));
    expect(deleting.onScreen()).toEqual(deleting.onServer());
    expect(money()).toEqual({ revolut: 750, aside: 0, free: 750 });
  });
});
