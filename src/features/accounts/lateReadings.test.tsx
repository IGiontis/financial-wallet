import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const slow = vi.hoisted(() => ({ ms: 0 }));
vi.mock("../../firebase/firestoreApi", async () => {
  const { api } = (await import("../../test/queuedServer")).fs;
  const getDoc = async (at: Parameters<typeof api.getDoc>[0]) => {
    const seen = await api.getDoc(at);
    await new Promise((r) => setTimeout(r, slow.ms));
    return seen;
  };
  return { ...api, getDoc };
});
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../lib/localStore", async () => (await import("../../test/queuedServer")).fs.localStore);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useHasAccess: () => true }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));

import { allLanded, endOfTest, memory, settle, startOfTest, wrapper } from "../../test/queuedApp";
import { fs, type Data } from "../../test/queuedServer";
import type { CreateTransactionDTO, Transaction } from "../../shared/types/IndexTypes";
import { useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { useCreateTransaction, useUpdateTransaction } from "../transactions/hooks/useTransactions";
import { ACCOUNTS_KEY, CHECK_INS_KEY, expectedByAccount, withAccounts, withReading, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import { useMoneyAccounts } from "./useMoneyAccounts";

// Readings and cards made with no connection, against what the phone wrote meanwhile. Alpha read at 900 on the 5th, shoes for 100 in it.
const day = (d: number) => new Date(2027, 0, d);
const bank = (id: string): MoneyAccount => ({ id, name: id, kind: "bank" });
const ALPHA = { ...bank("alpha"), main: true };
const reading = (id: string, at: Date, amounts: Record<string, number>): BalanceCheckIn => ({ id, at: at.toISOString(), amounts });
const spent = (id: string, accountId: string, amount: number, d: number) =>
  ({ id, userId: "u1", type: "expense", amount, date: day(d), createdAt: day(d), updatedAt: day(d), categoryId: "c", description: id, accountId }) as Transaction;
const R5 = reading("r5", day(5), { alpha: 900 });
const shoes = spent("shoes", "alpha", 100, 3);
const correction = { transactionId: "shoes", data: { amount: 80 }, counted: { accounts: [ALPHA], moves: [{ was: shoes, is: { ...shoes, amount: 80 } }] } };

const openApp = async () => {
  const { result } = renderHook(() => ({ money: useMoneyAccounts(), create: useCreateTransaction(), update: useUpdateTransaction(), incomes: useWorkspaceSetting<{ id: string }[]>("incomes", []) }), { wrapper });
  await waitFor(() => expect(result.current.money.missing).toBe(false));
  await settle();
  const cards = () => expectedByAccount(result.current.money.accounts, result.current.money.latest, result.current.money.transactions);
  const gaps = () => result.current.money.readings.map((r) => r.unlogged);
  /** As `AccountsPage` records one. */
  const read = (at: Date, amounts: Record<string, number>, card?: MoneyAccount) => {
    const { accounts, transactions, setAccounts, setCheckIns } = result.current.money;
    act(() => {
      if (card) setAccounts((list) => withAccounts(list, [card]));
      setCheckIns((list) => withReading(list, reading("here", at, amounts), accounts, transactions));
    });
  };
  return { result, cards, gaps, read };
};
const stored = () => (fs.state.server.get("users/u1")!.workspace as Data)[CHECK_INS_KEY] as BalanceCheckIn[];
const phone = (accounts: MoneyAccount[], checkIns: BalanceCheckIn[], records: Transaction[] = []) =>
  fs.elsewhere({ "users/u1": { workspace: { [ACCOUNTS_KEY]: accounts, [CHECK_INS_KEY]: checkIns, incomes: [] } }, ...Object.fromEntries(records.map((r) => [`transactions/${r.id}`, { ...r }])) });
const back = async (ms = 8000) => {
  act(() => fs.signal(true));
  await settle(ms);
  await allLanded();
  // The records as the next natural refresh brings them.
  await act(() => memory.client.refetchQueries({ queryKey: ["transactions"] }));
  await settle();
};
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

let clock: ReturnType<typeof setInterval>;
beforeEach(() => {
  localStorage.clear();
  startOfTest({ "users/u1": { id: "u1", currency: "EUR", workspace: { [ACCOUNTS_KEY]: [ALPHA], [CHECK_INS_KEY]: [R5], incomes: [] } }, "transactions/shoes": { ...shoes } });
  // The clock runs, or every write would look newer than every read.
  let last = performance.now();
  clock = setInterval(() => {
    const now = performance.now();
    vi.setSystemTime(Date.now() + now - last);
    last = now;
  }, 1);
});
afterEach(() => {
  clearInterval(clock);
  slow.ms = 0;
  endOfTest();
});

it.each([[7], [12]])("a card of 200 added on the 10th, the phone having read Alpha at 640 on the %ith: 640 and 200", async (d) => {
  const app = await openApp();
  act(() => fs.signal(false));
  app.read(day(10), { new: 200 }, bank("new"));
  await settle(900);
  phone([ALPHA], [R5, reading("phone", day(d), { alpha: 640 })]);
  await back();
  expect(app.cards()).toEqual({ alpha: 640, new: 200 });
  // 900 − 640: found once, by the phone.
  expect(app.gaps().reduce<number>((sum, gap) => sum + (gap ?? 0), 0)).toBe(-260);
});

it("the phone's card, with a record this device has not heard of: 500 − 30", async () => {
  const app = await openApp();
  act(() => fs.signal(false));
  app.read(day(10), { alpha: 870 });
  await settle(900);
  phone([ALPHA, bank("theirs")], [R5, reading("joins", day(8), { alpha: 900, theirs: 500 })], [spent("tea", "theirs", 30, 9)]);
  later(60);
  await back();
  expect(app.cards()).toEqual({ alpha: 870, theirs: 470 });
});

it("an expense and then a reading that holds it, both today, sent two hours later: 870 stays 870", async () => {
  const app = await openApp();
  act(() => fs.signal(false));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  act(() => app.result.current.create.mutate({ type: "expense", amount: 30, categoryId: "c", description: "tea", date: today, accountId: "alpha" } as CreateTransactionDTO));
  await settle(900);
  later(10);
  app.read(new Date(), { alpha: 870 });
  await settle(900);
  later(120);
  await back();
  expect([app.cards(), app.gaps()]).toEqual([{ alpha: 870 }, [undefined, 0]]);
});

it("another list saved: the phone's reading is not shown without the records it counted", async () => {
  const app = await openApp();
  // The phone: 150 written on the 7th, 750 read on the 9th (nothing missing), 40 more on the 11th.
  phone([ALPHA], [R5, reading("phone", day(9), { alpha: 750 })], [spent("tv", "alpha", 150, 7), spent("food", "alpha", 40, 11)]);
  act(() => app.result.current.incomes[1]((list) => [...list, { id: "i" }]));
  await settle(1500);
  await allLanded();
  expect([app.cards(), app.gaps()]).toEqual([{ alpha: 710 }, [undefined, 0]]);
});

it("a reading waiting, and a correction that is refused as the phone deleted the expense: the 20 are in no reading", async () => {
  const app = await openApp();
  act(() => fs.signal(false));
  app.read(day(10), { alpha: 870 });
  act(() => app.result.current.update.mutate(correction));
  await settle(900);
  fs.elsewhere({ "transactions/shoes": null });
  await back();
  expect([stored().map((r) => r.amounts.alpha), app.cards()]).toEqual([[900, 870], { alpha: 870 }]);
});

it("a correction on its way while another list's copy comes: 920 on screen, as on the account", async () => {
  const app = await openApp();
  act(() => app.result.current.incomes[1]((list) => [...list, { id: "i" }]));
  await settle(500);
  slow.ms = 600;
  act(() => app.result.current.update.mutate(correction));
  await settle(1500);
  await allLanded();
  expect([stored().map((r) => r.amounts.alpha), app.cards()]).toEqual([[920], { alpha: 920 }]);
});
