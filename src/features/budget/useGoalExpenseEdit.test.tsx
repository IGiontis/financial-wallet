import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvestmentContribution, InvestmentGoal, Transaction, UpdateTransactionDTO } from "../../shared/types/IndexTypes";
import { computeGoalStats } from "./investmentsUtils";
import { useGoalExpenseEdit } from "./useGoalExpenseEdit";

// The form's hook: when an expense a goal paid can be corrected, on which lists it is worked out, and what is sent. The
// figures themselves: `goalExpenseEdit.test.ts`. By hand here: 500 put in, 180 of it paid the hotel; 320 left.

const day = (d: number, hour = 0) => new Date(2026, 5, d, hour);
const on = vi.hoisted(() => ({
  goals: { data: [] as unknown[], missing: false, isError: false },
  contributions: [] as unknown[],
  money: { latest: undefined as unknown, transactions: [] as unknown[], isLoading: false },
  asked: [] as (boolean | undefined)[],
  send: vi.fn(),
}));
vi.mock("./useInvestments", () => ({
  useInvestmentGoals: ({ fetch }: { fetch?: boolean }) => (on.asked.push(fetch), on.goals),
  useAllContributions: ({ fetch }: { fetch?: boolean }) => (on.asked.push(fetch), { data: on.contributions }),
  useGoalMoney: () => ({ mutateAsync: on.send }),
}));
vi.mock("../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => on.money }));
let made = 0;
vi.mock("../../firebase/firestore", () => ({ newDocId: () => `new-${++made}` }));

const stamps = { userId: "u", createdAt: day(5, 12), updatedAt: day(5, 12) };
const mirror = (id: string, amount: number, contributionType: "deposit" | "withdrawal", d: number, more: Partial<Transaction> = {}) =>
  ({ id, amount, type: "investment", categoryId: "", description: "Trip", date: day(d), isInvestmentTransaction: true, isGoalTransaction: true, goalId: "g", goalName: "Trip", contributionType, accountId: "A", ...stamps, ...more }) as Transaction;
const hotel = { id: "hotel", amount: 180, type: "expense", categoryId: "travel", description: "Hotel", date: day(5), accountId: "A", fromGoalId: "g", fromGoalName: "Trip", fromGoalAmount: 180, ...stamps } as Transaction;
const form = (more: Partial<UpdateTransactionDTO>): UpdateTransactionDTO => ({ amount: 180, type: "expense", categoryId: "travel", description: "Hotel", notes: null, accountId: "A", ...more });

function seed({ heldBy, ended }: { heldBy?: string; ended?: InvestmentGoal["ended"] } = {}) {
  const mirrors = [mirror("in", 500, "deposit", 1, { heldBy }), mirror("out", 180, "withdrawal", 5, { heldBy, paidExpenseId: "hotel" })];
  const contributions = mirrors.map(({ id, amount, date, contributionType, accountId, paidExpenseId }) => ({ id: `c-${id}`, goalId: "g", amount, date, contributionType, accountId, heldBy, paidExpenseId, ...stamps }) as InvestmentContribution);
  on.contributions = contributions;
  on.goals = { data: [computeGoalStats({ id: "g", userId: "u", name: "Trip", goalType: "targeted", targetAmount: 900, isActive: true, ended, createdAt: day(1), updatedAt: day(1) } as InvestmentGoal, contributions)], missing: false, isError: false };
  on.money = { latest: undefined, transactions: [...mirrors, hotel], isLoading: false };
}
const hook = (wanted = true) => renderHook(() => useGoalExpenseEdit(hotel, wanted)).result.current;

beforeEach(() => {
  made = 0;
  on.asked = [];
  on.send.mockReset().mockResolvedValue(undefined);
  seed();
});

describe("useGoalExpenseEdit", () => {
  it("180 made 200 with the goal open: worked out on the lists of the device", () => {
    const { open, byHolder, loading, edit } = hook();
    expect([open, byHolder, loading]).toEqual([true, false, false]);
    const { before, pays, left } = edit(form({ amount: 200 }));
    // 500 − 200, not 320 − 200.
    expect([before, pays, left]).toEqual([180, 200, 300]);
  });

  it("an ordinary expense reads no goal, and has none", () => {
    const { open, loading } = hook(false);
    expect([open, loading]).toEqual([false, false]);
    expect(new Set(on.asked)).toEqual(new Set([false]));
  });

  it("closed, the goal pays nothing again", () => {
    seed({ ended: { how: "spent", on: "2026-06-10", saved: 320, spent: 320, contributionIds: [], transactionIds: [] } });
    expect(hook().open).toBe(false);
  });

  it("not known while the goals or the records have not come; known to have failed, no longer waited for", () => {
    on.goals = { data: [], missing: true, isError: false };
    expect(hook().loading).toBe(true);
    on.goals = { data: [], missing: true, isError: true };
    expect(hook().loading).toBe(false);
    seed();
    on.money = { ...on.money, isLoading: true };
    expect(hook().loading).toBe(true);
  });

  it("paid by who held it: no card is behind it", () => {
    seed({ heldBy: "Nikos" });
    const { byHolder, edit } = hook();
    expect(byHolder).toBe(true);
    expect(edit(form({ amount: 200 })).records.refund.changes[1].data).toMatchObject({ amount: 200, heldBy: "Nikos", accountId: "A" });
  });

  it("the last reading of the banks counts: taken that evening, it holds the withdrawal as it does the expense", () => {
    const marked = () => hook().edit(form({ amount: 200 })).records.refund.changes[1].data.inReading;
    expect(marked()).toBeNull();
    on.money = { ...on.money, latest: { at: day(5, 20) } };
    expect(marked()).toBe(true);
    on.money = { ...on.money, latest: { at: day(5, 8) } };
    expect(marked()).toBeNull();
  });

  it("saved: the records as worked out, for this goal; refused, it says so", async () => {
    const { edit, save } = hook();
    const worked = edit(form({ amount: 200 }));
    const failed = vi.fn();
    await act(() => save(worked, failed));
    expect(on.send).toHaveBeenCalledTimes(1);
    expect(on.send.mock.calls[0][0]).toEqual({ goalId: "g", records: worked.records });
    expect(failed).not.toHaveBeenCalled();

    on.send.mockRejectedValue(new Error("permission-denied"));
    await act(() => save(worked, failed));
    await act(async () => {});
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("offline, a change that takes one of its withdrawals away is refused before anything is sent; one that changes them is not", async () => {
    // The hotel's 180 came out in two: 100 and 80, both on card A. At 50 one withdrawal is enough.
    const parts = [mirror("in", 500, "deposit", 1), mirror("out", 100, "withdrawal", 5, { paidExpenseId: "hotel" }), mirror("out2", 80, "withdrawal", 5, { paidExpenseId: "hotel" })];
    on.contributions = parts.map(({ id, amount, date, contributionType, accountId, paidExpenseId }) => ({ id: `c-${id}`, goalId: "g", amount, date, contributionType, accountId, paidExpenseId, ...stamps }));
    on.money = { ...on.money, transactions: [...parts, hotel] };
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const twoIntoOne = hook().edit(form({ amount: 50 }));
    expect(twoIntoOne.records.gone).toEqual({ contributionIds: ["c-out2"], transactionIds: ["out2"] });
    expect(() => hook().save(twoIntoOne, vi.fn())).toThrow("needs a connection");
    expect(on.send).not.toHaveBeenCalled();
    seed();
    const { save, edit } = hook();
    await act(() => save(edit(form({ amount: 200 })), vi.fn()));
    expect(on.send).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});
