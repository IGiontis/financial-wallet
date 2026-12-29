import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useAccountList, useMoneyAccounts } from "./useMoneyAccounts";
import { ACCOUNTS_KEY, CHECK_INS_KEY, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import type { Transaction } from "../../shared/types/IndexTypes";

// Two places, two readings either side of a month's end, and every kind of record between them.
//
//   30 Nov 20:00   Alpha 1.000,00 + Cash 50,00                    = 1.050,00
//   30 Nov 21:30   coffee −3,10 (after the reading, same day)
//    1 Dec         groceries −45,25
//    2 Dec         100 from Alpha to Cash                          (two halves: 0 in all)
//    3 Dec         150 into a goal (stays in the bank), 80 into an investment (left)
//    4 Dec         60 lent to Nikos (left, though not spent)
//    5 Dec         50 out of the goal (it was in the bank all along)
//    7 Dec 20:00   Alpha 706,65 + Cash 150,00                      =   856,65

const store = vi.hoisted(() => ({
  user: undefined as { workspace?: Record<string, unknown> } | undefined,
  transactions: undefined as unknown[] | undefined,
  asked: [] as unknown[],
  saveWorkspaceValue: vi.fn(async () => {}),
}));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../firebase/firestore", () => ({
  // No user set: the account never answers.
  getUser: () => (store.user ? Promise.resolve(store.user) : new Promise(() => {})),
  saveWorkspaceValue: store.saveWorkspaceValue,
}));
vi.mock("../transactions/hooks/useTransactions", () => ({
  useTransactions: (options: unknown) => {
    store.asked.push(options);
    return { data: store.transactions, isLoading: store.transactions === undefined };
  },
}));

let n = 0;
const tx = (amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u1", type: "expense", amount, categoryId: "c", description: "", date, createdAt: date, updatedAt: date, accountId: "alpha", ...over }) as Transaction;

const ACCOUNTS: MoneyAccount[] = [
  { id: "alpha", name: "Alpha", kind: "bank", main: true },
  { id: "cash", name: "Cash", kind: "cash" },
];
const FIRST: BalanceCheckIn = { id: "r1", at: new Date(2026, 10, 30, 20).toISOString(), amounts: { alpha: 1000, cash: 50 } };
const SECOND: BalanceCheckIn = { id: "r2", at: new Date(2026, 11, 7, 20).toISOString(), amounts: { alpha: 706.65, cash: 150 } };

const RECORDS = [
  tx(1200, new Date(2026, 10, 1), { type: "income" }),
  tx(100, new Date(2026, 10, 5)),
  tx(200, new Date(2026, 10, 10), { isGoalTransaction: true, contributionType: "deposit", goalId: "g" }),
  tx(3.1, new Date(2026, 10, 30, 21, 30)),
  tx(45.25, new Date(2026, 11, 1)),
  tx(100, new Date(2026, 11, 2), { transferId: "x", transferPart: "out" }),
  tx(100, new Date(2026, 11, 2), { transferId: "x", transferPart: "in", type: "income", accountId: "cash" }),
  tx(150, new Date(2026, 11, 3), { isGoalTransaction: true, contributionType: "deposit", goalId: "g" }),
  tx(80, new Date(2026, 11, 3), { isInvestmentTransaction: true, contributionType: "deposit", goalId: "i" }),
  tx(60, new Date(2026, 11, 4), { debtId: "d", debtPart: "loan" }),
  tx(50, new Date(2026, 11, 5), { type: "income", isGoalTransaction: true, contributionType: "withdrawal", goalId: "g" }),
];

function open<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(hook, { wrapper });
}
const holding = (accounts: unknown, checkIns: unknown) => ({ workspace: { [ACCOUNTS_KEY]: accounts, [CHECK_INS_KEY]: checkIns } });

beforeEach(() => {
  localStorage.clear();
  store.saveWorkspaceValue.mockClear();
  store.asked = [];
  store.user = holding(ACCOUNTS, [SECOND, FIRST]);
  store.transactions = RECORDS;
});

describe("the readings and what they found", () => {
  it("puts the readings in order and compares each with the records before it", async () => {
    const { result } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.readings).toHaveLength(2));
    const [first, second] = result.current.readings;

    // Before the first: 1.200 − 100 to spend beside the 200 in the goal, all in the bank.
    expect(first.total).toBe(1050);
    expect(first.appSaid).toBe(1100);

    // 1.050 − 3,10 − 45,25 − 80 − 60 = 861,65; the banks show 856,65, so 5,00 is not written down.
    expect(second.expected).toBe(861.65);
    expect(second.unlogged).toBe(-5);
    // Again, place by place: Alpha 1.000 − 3,10 − 45,25 − 100 − 80 − 60, Cash 50 + 100.
    expect(711.65 + 150).toBeCloseTo(861.65, 10);
    expect(result.current.latest).toBe(second);
  });

  it("counts the money to spend from each reading, less what sits in goals", async () => {
    const { result } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.anchors).toHaveLength(2));
    // 1.050 − 200 and 856,65 − (200 + 150 − 50).
    expect(result.current.anchors.map((a) => a.amount)).toEqual([850, 556.65]);
    // From one to the other: 850, less 3,10 + 45,25 + 150 + 80 + 60, plus the 50 set free, less the 5 unwritten.
    expect(850 - 3.1 - 45.25 - 150 - 80 - 60 + 50 - 5).toBeCloseTo(556.65, 10);
  });

  it("the forgotten 5,00 written down later closes the difference", async () => {
    store.transactions = [...RECORDS, tx(5, new Date(2026, 11, 6), { createdAt: new Date(2026, 11, 9) })];
    const { result } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.latest?.unlogged).toBe(0));
  });
});

describe("what the document holds is checked", () => {
  it("a malformed entry costs that entry only", async () => {
    store.user = holding([...ACCOUNTS, null, { id: "x", name: "No kind" }, { name: "No id", kind: "bank" }], [FIRST, null, { id: "bad", at: SECOND.at }, { id: "day", at: "never", amounts: { alpha: 1 } }, SECOND]);
    const { result } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.accounts).toEqual(ACCOUNTS));
    expect(result.current.readings.map((r) => r.total)).toEqual([1050, 856.65]);
  });

  it("an account no longer there is in no total", async () => {
    store.user = holding(ACCOUNTS, [{ ...FIRST, amounts: { ...FIRST.amounts, closed: 999 } }]);
    const { result } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.latest?.total).toBe(1050));
  });

  it("something that is not a list reads as none", async () => {
    store.user = holding("nonsense", { r1: FIRST });
    const { result } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.missing).toBe(false));
    expect(result.current.accounts).toEqual([]);
    expect(result.current.latest).toBeUndefined();
    expect(result.current.anchors).toEqual([]);
  });

  it("the plain list for the forms is the same accounts", async () => {
    store.user = holding([null, ...ACCOUNTS], []);
    const { result } = open(() => useAccountList());
    await waitFor(() => expect(result.current).toEqual(ACCOUNTS));
  });
});

describe("whether there is anything to show yet", () => {
  it("missing until both the records and the account have come", async () => {
    store.transactions = undefined;
    const { result, rerender } = open(() => useMoneyAccounts());
    await waitFor(() => expect(result.current.accounts).toHaveLength(2));
    expect(result.current.missing).toBe(true);
    expect(result.current.isLoading).toBe(true);
    store.transactions = RECORDS;
    rerender();
    expect(result.current.missing).toBe(false);
  });

  it("missing while the account has not answered, unless this device has a copy", () => {
    store.user = undefined;
    expect(open(() => useMoneyAccounts()).result.current.missing).toBe(true);
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(ACCOUNTS));
    const { result } = open(() => useMoneyAccounts());
    expect(result.current.missing).toBe(false);
    expect(result.current.accounts).toEqual(ACCOUNTS);
  });

  it("a screen that only listens does not ask for the records, nor wait for them", async () => {
    store.transactions = undefined;
    const { result } = open(() => useMoneyAccounts({ fetch: false }));
    await waitFor(() => expect(result.current.accounts).toHaveLength(2));
    expect(result.current.missing).toBe(false);
    expect(store.asked.every((o) => (o as { fetch: boolean }).fetch === false)).toBe(true);
  });
});

it("a new reading is worked out at once and saved under its own key", async () => {
  const { result, unmount } = open(() => useMoneyAccounts());
  await waitFor(() => expect(result.current.readings).toHaveLength(2));
  const third: BalanceCheckIn = { id: "r3", at: new Date(2026, 11, 8, 9).toISOString(), amounts: { alpha: 700, cash: 150 } };
  act(() => result.current.setCheckIns((before) => [...before, third]));
  // 856,65 with nothing written since, and the banks show 850,00.
  await waitFor(() => expect(result.current.latest?.unlogged).toBe(-6.65));
  // Leaving the screen sends what was waiting, once the account has been asked.
  unmount();
  await waitFor(() => expect(store.saveWorkspaceValue).toHaveBeenCalledExactlyOnceWith("u1", CHECK_INS_KEY, [SECOND, FIRST, third]));
});
