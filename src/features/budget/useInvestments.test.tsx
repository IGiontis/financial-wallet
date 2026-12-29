import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { investmentKeys, useAddContribution, useDeleteContribution, useDeleteGoal, useGoalMoney, useInvestmentGoals, useUpdateGoal } from "./useInvestments";
import { goalExpenseEdit } from "./goalExpenseEdit";
import { computeGoalStats } from "./investmentsUtils";
import { transactionKeys, useTransactions } from "../transactions/hooks/useTransactions";
import { goalHeldTotal } from "../accounts/accountsUtils";
import { goalPaid } from "../../shared/utils/moneyModel";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../../shared/types/IndexTypes";

// Goals: saving into one without re-reading everything, and deleting one
// without leaving its money behind.

const api = vi.hoisted(() => ({
  getInvestmentGoals: vi.fn(),
  createInvestmentGoal: vi.fn(),
  updateInvestmentGoal: vi.fn(),
  deleteInvestmentGoal: vi.fn(),
  getAllContributions: vi.fn(),
  createContributionWithTransaction: vi.fn(),
  deleteContribution: vi.fn(),
  getTransactions: vi.fn(),
  createTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  getCategories: vi.fn(),
  createCategories: vi.fn(),
  updateCategories: vi.fn(),
  deleteCategories: vi.fn(),
  newDocId: vi.fn(),
  writeGoalMoney: vi.fn(),
}));

vi.mock("../../firebase/firestore", () => api);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

const GOALS = investmentKeys.goals("u1");
const CONTRIBUTIONS = investmentKeys.contributions("u1");
const TXS = transactionKeys.all("u1");
const day = (d: number) => new Date(2026, 5, d);

const goal = (id: string): InvestmentGoal => ({ id, userId: "u1", name: id, goalType: "targeted", isActive: true, isCompleted: false, createdAt: day(1), updatedAt: day(1) });

/** The server: goal A holds €500, goal B €200, both from the Goals page; plus a coffee. */
function seedServer() {
  const contributions: InvestmentContribution[] = [];
  const transactions: Transaction[] = [{ id: "t-coffee", userId: "u1", amount: 3, type: "expense", categoryId: "food", date: day(5), description: "Coffee", createdAt: day(5), updatedAt: day(5) }];
  const add = (goalId: string, id: string, amount: number, contributionType: "deposit" | "withdrawal", date: Date) => {
    contributions.push({ id: `c-${id}`, userId: "u1", goalId, amount, contributionType, date, createdAt: date, updatedAt: date });
    transactions.push({
      id: `t-${id}`,
      userId: "u1",
      amount,
      type: "investment",
      categoryId: "",
      date,
      description: goalId,
      isInvestmentTransaction: true,
      isGoalTransaction: true,
      goalId,
      goalName: goalId,
      contributionType,
      createdAt: date,
      updatedAt: date,
    });
  };
  add("gA", "a1", 400, "deposit", day(2));
  add("gA", "a2", 200, "deposit", day(3));
  add("gA", "a3", 100, "withdrawal", day(4));
  add("gB", "b1", 200, "deposit", day(2));
  api.getInvestmentGoals.mockImplementation(() => Promise.resolve([goal("gA"), goal("gB")]));
  api.getAllContributions.mockImplementation(() => Promise.resolve(contributions.map((c) => ({ ...c }))));
  api.getTransactions.mockImplementation(() => Promise.resolve(transactions.map((t) => ({ ...t }))));
}

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const txs = () => client.getQueryData<Transaction[]>(TXS);
const contributions = () => client.getQueryData<InvestmentContribution[]>(CONTRIBUTIONS);

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } });
  seedServer();
  api.newDocId.mockImplementation((collection: string) => `${collection}-new`);
});

async function mountWith<T>(useMutationHook: () => T) {
  const hook = renderHook(() => ({ goals: useInvestmentGoals(), txs: useTransactions(), mutation: useMutationHook() }), { wrapper });
  await waitFor(() => expect(hook.result.current.goals.data).toHaveLength(2));
  await waitFor(() => expect(hook.result.current.txs.isSuccess).toBe(true));
  return hook;
}

function expectNoRefetch() {
  expect(api.getInvestmentGoals).toHaveBeenCalledTimes(1);
  expect(api.getAllContributions).toHaveBeenCalledTimes(1);
  expect(api.getTransactions).toHaveBeenCalledTimes(1);
}

/** Banks & cash's "in goals" against what the goals on screen say they hold. */
function heldVsSaved(goals: { totalSaved: number }[]) {
  return { held: goalHeldTotal(txs() ?? []), saved: goals.reduce((sum, g) => sum + g.totalSaved, 0) };
}

describe("useAddContribution", () => {
  const vars = () => ({ data: { goalId: "gB", amount: 50, contributionType: "deposit" as const, date: day(8), notes: undefined }, goalName: "gB", isGoalTransaction: true });

  it("puts the contribution and its mirror on screen under their real ids, and never refetches", async () => {
    api.createContributionWithTransaction.mockResolvedValue({ contributionId: "investmentContributions-new", transactionId: "transactions-new" });
    const { result } = await mountWith(useAddContribution);

    await act(() => result.current.mutation.mutateAsync(vars()));
    await settle();

    expectNoRefetch();
    expect(api.createContributionWithTransaction).toHaveBeenCalledWith("u1", vars().data, expect.objectContaining({ goalId: "gB", isGoalTransaction: true, amount: 50 }), {
      contributionId: "investmentContributions-new",
      transactionId: "transactions-new",
    }, undefined);
    expect(contributions()?.find((c) => c.id === "investmentContributions-new")).toMatchObject({ goalId: "gB", amount: 50, userId: "u1" });
    expect(txs()?.find((t) => t.id === "transactions-new")).toMatchObject({ goalId: "gB", amount: 50, isInvestmentTransaction: true, isGoalTransaction: true, type: "investment" });
    // The goal's figures and Banks & cash move together.
    const b = result.current.goals.data.find((g) => g.id === "gB")!;
    expect(b.totalSaved).toBe(250);
    expect(heldVsSaved(result.current.goals.data)).toEqual({ held: 750, saved: 750 });
  });

  it("spent: the withdrawal and its expense are one save, name each other, and only the goal goes down", async () => {
    let made = 0;
    api.newDocId.mockImplementation((collection: string) => `${collection}-${++made}`);
    api.createContributionWithTransaction.mockResolvedValue({});
    const { result } = await mountWith(useAddContribution);
    const expense = { type: "expense" as const, amount: 80, categoryId: "tech", description: "Charger", date: day(8) };

    await act(() => result.current.mutation.mutateAsync({ data: { goalId: "gB", amount: 80, contributionType: "withdrawal", date: day(8) }, goalName: "gB", isGoalTransaction: true, expense }));
    await settle();

    expectNoRefetch();
    expect(api.createContributionWithTransaction).toHaveBeenCalledTimes(1);
    const [, , mirror, ids, paid] = api.createContributionWithTransaction.mock.calls[0];
    expect(mirror.paidExpenseId).toBe(ids.expenseId);
    expect(paid).toMatchObject({ amount: 80, fromGoalId: "gB", fromGoalName: "gB", fromGoalAmount: 80 });
    // On screen: the expense under the id that was written, paid whole by the goal.
    const shown = txs()!.find((t) => t.id === ids.expenseId)!;
    expect([shown.amount, goalPaid(shown)]).toEqual([80, 80]);
    // The goal is 80 down, and so is what the banks say is set aside.
    expect(result.current.goals.data.find((g) => g.id === "gB")!.totalSaved).toBe(120);
    expect(heldVsSaved(result.current.goals.data)).toEqual({ held: 620, saved: 620 });
  });

  it("rolls both lists back when the write fails", async () => {
    api.createContributionWithTransaction.mockRejectedValue(new Error("permission-denied"));
    const { result } = await mountWith(useAddContribution);
    const before = { contributions: contributions(), txs: txs() };
    api.getAllContributions.mockImplementation(() => new Promise(() => {}));
    api.getTransactions.mockImplementation(() => new Promise(() => {}));

    await act(() => result.current.mutation.mutateAsync(vars()).catch(() => {}));

    expect(contributions()).toEqual(before.contributions);
    expect(txs()).toEqual(before.txs);
  });
});

describe("useUpdateGoal", () => {
  const goals = () => client.getQueryData<InvestmentGoal[]>(GOALS)!;

  it("shows the change and keeps it, without reading the goals again", async () => {
    api.updateInvestmentGoal.mockResolvedValue(undefined);
    const { result } = await mountWith(useUpdateGoal);
    const other = goals().find((g) => g.id === "gB");

    await act(() => result.current.mutation.mutateAsync({ goalId: "gA", data: { targetAmount: 1000, notes: "July" } }));
    await settle();

    expectNoRefetch();
    expect(api.updateInvestmentGoal).toHaveBeenCalledWith("gA", { targetAmount: 1000, notes: "July" });
    expect(goals().find((g) => g.id === "gA")).toMatchObject({ name: "gA", targetAmount: 1000, notes: "July" });
    expect(goals().find((g) => g.id === "gB")).toEqual(other);
    // By hand: 400 + 200 − 100 is half of 1.000.
    expect(result.current.goals.data.find((g) => g.id === "gA")).toMatchObject({ totalSaved: 500, percentageReached: 50 });
  });

  it("refused, the goal is as it was and the server is asked", async () => {
    api.updateInvestmentGoal.mockRejectedValue(new Error("permission-denied"));
    const { result } = await mountWith(useUpdateGoal);
    const before = goals();
    await act(() => result.current.mutation.mutateAsync({ goalId: "gA", data: { targetAmount: 1000 } }).catch(() => {}));
    await settle();
    expect(goals()).toEqual(before);
    expect(api.getInvestmentGoals).toHaveBeenCalledTimes(2);
  });
});

describe("useDeleteGoal", () => {
  it("takes the goal, its contributions and their mirrors out of every list, without refetching", async () => {
    api.deleteInvestmentGoal.mockResolvedValue({ contributionIds: ["c-a1", "c-a2", "c-a3"], transactionIds: ["t-a1", "t-a2", "t-a3"] });
    const { result } = await mountWith(useDeleteGoal);
    expect(heldVsSaved(result.current.goals.data)).toEqual({ held: 700, saved: 700 });

    await act(() => result.current.mutation.mutateAsync("gA"));
    await settle();

    expect(api.deleteInvestmentGoal).toHaveBeenCalledWith("u1", "gA");
    expectNoRefetch();
    expect(client.getQueryData<InvestmentGoal[]>(GOALS)?.map((g) => g.id)).toEqual(["gB"]);
    expect(contributions()?.map((c) => c.id)).toEqual(["c-b1"]);
    expect(txs()?.map((t) => t.id).sort()).toEqual(["t-b1", "t-coffee"]);
    // The invariant the bug broke: "in goals" is what the remaining goals hold.
    expect(heldVsSaved(result.current.goals.data)).toEqual({ held: 200, saved: 200 });
  });
});

describe("useDeleteContribution", () => {
  it("takes the contribution and the mirror the delete found out of both lists", async () => {
    api.deleteContribution.mockResolvedValue({ transactionId: "t-a2" });
    const { result } = await mountWith(useDeleteContribution);
    const c = contributions()!.find((x) => x.id === "c-a2")!;

    await act(() => result.current.mutation.mutateAsync(c));
    await settle();

    expect(api.deleteContribution).toHaveBeenCalledWith("u1", c);
    expectNoRefetch();
    expect(contributions()?.map((x) => x.id)).not.toContain("c-a2");
    expect(txs()?.map((t) => t.id)).not.toContain("t-a2");
    expect(heldVsSaved(result.current.goals.data)).toEqual({ held: 500, saved: 500 });
  });
});

// By hand: goal A holds 500; a tent of 120 is paid out of it on the 6th.
describe("useGoalMoney — an expense the goal paid, corrected", () => {
  let made = 0;
  const tent = () => txs()!.find((t) => t.id === "tent")!;
  const correction = (data: { amount: number; date?: Date }) => {
    const ofA = contributions()!.filter((c) => c.goalId === "gA");
    const form = { type: "expense" as const, categoryId: "travel", description: "Tent", notes: null, ...data };
    return { goalId: "gA", records: goalExpenseEdit(computeGoalStats(goal("gA"), ofA), ofA, txs()!, tent(), form, { words: { spent: "spent", back: "back", fromGoal: "" }, newId: () => `made-${++made}` }).records };
  };
  /** What the goal has, as the page and as the banks say it (goal B's 200 off), what the tent cost and the goal paid of it. */
  const say = (goals: { id: string; totalSaved: number }[]) => [goals.find((g) => g.id === "gA")!.totalSaved, goalHeldTotal(txs()!) - 200, tent().amount, goalPaid(tent())];

  beforeEach(async () => {
    made = 0;
    const [seeded, rows] = [await api.getAllContributions(), await api.getTransactions()] as [InvestmentContribution[], Transaction[]];
    const paid = { userId: "u1", amount: 120, date: day(6), createdAt: day(6), updatedAt: day(6) };
    seeded.push({ ...paid, id: "c-tent", goalId: "gA", contributionType: "withdrawal", paidExpenseId: "tent" });
    rows.push(
      { ...paid, id: "t-tent", type: "investment", categoryId: "", description: "gA", isInvestmentTransaction: true, isGoalTransaction: true, goalId: "gA", goalName: "gA", contributionType: "withdrawal", paidExpenseId: "tent" },
      { ...paid, id: "tent", type: "expense", categoryId: "travel", description: "Tent", fromGoalId: "gA", fromGoalName: "gA", fromGoalAmount: 120 },
    );
    api.getAllContributions.mockImplementation(() => Promise.resolve(seeded)).mockClear();
    api.getTransactions.mockImplementation(() => Promise.resolve(rows)).mockClear();
  });

  it("corrected again while the first is still being written: both are, and the last is what is shown", async () => {
    const landed: (() => void)[] = [];
    api.writeGoalMoney.mockImplementation(() => new Promise<void>((resolve) => landed.push(resolve)));
    const { result } = await mountWith(useGoalMoney);
    expect(say(result.current.goals.data)).toEqual([380, 380, 120, 120]);

    const calls: Promise<unknown>[] = [];
    const vars = correction({ amount: 100 });
    // The very same press twice is one.
    await act(async () => void calls.push(result.current.mutation.mutateAsync(vars), result.current.mutation.mutateAsync(vars)));
    await settle();
    expect(say(result.current.goals.data)).toEqual([400, 400, 100, 100]);

    // Neither adds a record: nothing but the call itself tells them apart.
    await act(async () => void calls.push(result.current.mutation.mutateAsync(correction({ amount: 75.5 }))));
    await settle();
    expect(api.writeGoalMoney.mock.calls.map(([, , records]) => records.refund.changes[0].data.amount)).toEqual([100, 75.5]);

    await act(async () => {
      landed.forEach((land) => land());
      await Promise.all(calls);
    });
    await settle();
    // 500 − 75,50.
    expect(say(result.current.goals.data)).toEqual([424.5, 424.5, 75.5, 75.5]);
    expectNoRefetch();
  });

  it("given another day, the list stays newest first", async () => {
    const { result } = await mountWith(useGoalMoney);
    api.writeGoalMoney.mockResolvedValue(undefined);
    for (const date of [new Date(2020, 0, 5), new Date()]) {
      await act(async () => void (await result.current.mutation.mutateAsync(correction({ amount: 100, date }))));
      const days = txs()!.map((tx) => (tx.date as Date).getTime());
      expect(txs()!.find((tx) => tx.id === "tent")!.date).toEqual(date);
      expect(days).toEqual([...days].sort((a, b) => b - a));
    }
  });

  it("a withdrawal no longer needed leaves both lists at once, and is back when the write is refused", async () => {
    const { result } = await mountWith(useGoalMoney);
    const { records } = correction({ amount: 100 });
    const without = { ...records, refund: { ...records.refund, changes: records.refund.changes.slice(0, 1), contributionChanges: [] }, gone: { contributionIds: ["c-tent"], transactionIds: ["t-tent"] } };
    const before = { contributions: contributions(), txs: txs() };
    let refuse!: (error: Error) => void;
    api.writeGoalMoney.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    api.getAllContributions.mockImplementation(() => new Promise(() => {}));
    api.getTransactions.mockImplementation(() => new Promise(() => {}));

    let attempt!: Promise<unknown>;
    await act(async () => void (attempt = result.current.mutation.mutateAsync({ goalId: "gA", records: without }).catch(() => {})));
    await settle();
    expect(contributions()!.map((c) => c.id)).not.toContain("c-tent");
    expect(txs()!.map((t) => t.id)).not.toContain("t-tent");
    // 500 again, both ways.
    expect(say(result.current.goals.data).slice(0, 2)).toEqual([500, 500]);

    await act(async () => {
      refuse(new Error("permission-denied"));
      await attempt;
    });
    expect(contributions()).toEqual(before.contributions);
    expect(txs()).toEqual(before.txs);
  });
});
