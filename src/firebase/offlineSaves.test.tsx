import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

// The signal drops with the app open, things are saved, and the connection comes back — with the app still open, or after it was
// closed. The app's own query client, hooks and data layer run over a small Firestore that keeps its queue as the real one does
// (`test/queuedServer.ts`). Every figure is worked by hand.

vi.mock("./firestoreApi", async () => (await import("../test/queuedServer")).fs.api);
vi.mock("./config", () => ({ db: {}, auth: {} }));
vi.mock("../lib/localStore", async () => (await import("../test/queuedServer")).fs.localStore);
vi.mock("../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../shared/hooks/useHasAccess", () => ({ useHasAccess: () => true }));
const toasts = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("react-toastify", () => ({ toast: toasts }));

import { allLanded, closeApp, endOfTest, settle, startOfTest, wrapper } from "../test/queuedApp";
import { fs, type Data } from "../test/queuedServer";
import { currentBalance } from "../shared/utils/balance";
import { isEarning, isSpending } from "../shared/utils/moneyModel";
import { useBills, useMarkBillPaid, useUnmarkBillPaid, useUpdateBillPayment } from "../features/bills/useBills";
import { useAddContribution, useInvestmentGoals } from "../features/budget/useInvestments";
import { useBusinessEntries, useSaveClosing, type ClosingSave } from "../features/business/useBusiness";
import { useDebts, useHealDebtCash, useRecordRepayment, useUpdateRepayment } from "../features/debts/useDebts";
import { useCreateTransaction, useTransactions, useUpdateTransaction } from "../features/transactions/hooks/useTransactions";
import { useSaveTransfer } from "../features/transactions/hooks/useTransfers";
import { transferRecords } from "../features/transactions/transfers";
import type { Transaction } from "../shared/types/IndexTypes";

const day = (d: number) => new Date(2027, 0, d);
const stamp = { createdAt: day(1), updatedAt: day(1) };
const mine = { userId: "u1", ...stamp };

// January 2027, everything on the main account: salary 1.000, coffee 3,50, the gym's bill 30 with its expense, a day at the kiosk that
// made 120, and 300 borrowed from Nikos. In: 1.000 + 120 + 300 = 1.420. Out: 3,50 + 30 = 33,50. Balance 1.386,50.
const SEED: Record<string, Data> = {
  "users/u1": { id: "u1", currency: "EUR", workspace: {} },
  "transactions/salary": { ...mine, type: "income", amount: 1000, date: day(2), categoryId: "work", description: "Salary" },
  "transactions/coffee": { ...mine, type: "expense", amount: 3.5, date: day(3), categoryId: "food", description: "Coffee" },
  "transactions/t-gym": { ...mine, type: "expense", amount: 30, date: day(5), categoryId: "sport", description: "Gym", billId: "gym" },
  "transactions/t-kiosk": { ...mine, type: "income", amount: 120, date: day(6), categoryId: "business", description: "Kiosk", businessId: "biz", businessEntryId: "c1" },
  "transactions/debt_nikos": { ...mine, type: "income", amount: 300, date: day(7), categoryId: "debt", description: "Nikos", debtId: "nikos", debtPart: "loan" },
  "bills/gym": { ...mine, name: "Gym", amount: 30, categoryId: "sport", frequency: "monthly", dueDay: 5, isActive: true },
  "bills/power": { ...mine, name: "Power", amount: 80, categoryId: "home", frequency: "monthly", dueDay: 28, isActive: true },
  "billPayments/p-gym": { ...mine, billId: "gym", periodKey: "2027-01", amount: 30, paidDate: day(5), transactionId: "t-gym" },
  "investmentGoals/trip": { ...mine, name: "Trip", goalType: "target", targetAmount: 500, isActive: true, isCompleted: false },
  "debts/nikos": { ...mine, person: "Nikos", direction: "owed_by_me", amount: 300, date: day(7), accountId: "" },
  "businessEntries/c1": { ...mine, businessId: "biz", date: day(6), incomes: [{ lineId: "sales", amount: 120 }], expenses: [], lineIds: ["sales"], linkedTransactionId: "t-kiosk" },
};

/** The app, open on every list. */
async function openApp() {
  const view = renderHook(
    () => ({
      transactions: useTransactions(),
      debts: useDebts(),
      bills: useBills(),
      goals: useInvestmentGoals(),
      closings: useBusinessEntries(),
      create: useCreateTransaction(),
      update: useUpdateTransaction(),
      transfer: useSaveTransfer(),
      deposit: useAddContribution(),
      pay: useMarkBillPaid(),
      unpay: useUnmarkBillPaid(),
      repay: useRecordRepayment(),
      editRepayment: useUpdateRepayment(),
      editPayment: useUpdateBillPayment(),
      close: useSaveClosing(),
    }),
    { wrapper },
  );
  await waitFor(() => {
    const { transactions, debts, bills, goals, closings } = view.result.current;
    // `data` read here: a query tells its screen only of what it has read.
    expect(transactions.data && debts.data && bills.data && closings.data && !goals.missing).toBe(true);
  });
  await settle();
  return view;
}
type App = Awaited<ReturnType<typeof openApp>>;

/** The figures of the screens, from the lists the device holds. */
function figures(app: App) {
  const { transactions, debts, bills, goals } = app.result.current;
  const rows = transactions.data!;
  const sum = (of: Transaction[]) => Math.round(of.reduce((s, tx) => s + tx.amount, 0) * 100) / 100;
  return {
    balance: currentBalance(rows),
    spent: sum(rows.filter(isSpending)),
    earned: sum(rows.filter(isEarning)),
    goal: goals.data[0].totalSaved,
    owed: debts.data![0].remaining,
    billsPaid: bills.data!.flatMap((b) => b.payments.map((p) => `${p.billId} ${p.amount}`)).sort(),
  };
}
/** The same from the server's documents, added up here without the app's helpers. */
function onServer() {
  const docs = (name: string) => [...fs.state.server].filter(([path]) => path.startsWith(`${name}/`)).map(([, data]) => data as Data & { amount: number });
  const tx = docs("transactions");
  const cents = (n: number) => Math.round(n * 100) / 100;
  const total = (of: typeof tx) => cents(of.reduce((s, d) => s + d.amount, 0));
  const plain = tx.filter((d) => !d.transferId && !d.goalId && !(d.debtId && d.debtPart !== "interest"));
  return {
    balance: cents(tx.reduce((s, d) => s + (d.type === "income" ? d.amount : -d.amount), 0)),
    spent: total(plain.filter((d) => d.type === "expense")),
    earned: total(plain.filter((d) => d.type === "income")),
    goal: total(docs("investmentContributions")),
    owed: 300 - total(docs("debtPayments")),
    billsPaid: docs("billPayments").map((p) => `${p.billId} ${p.amount}`).sort(),
  };
}

const toZero: ClosingSave = {
  editing: { id: "c1", previousTransactionId: "t-kiosk", storedDate: day(6) },
  closing: { businessId: "biz", date: day(6), incomes: [{ lineId: "sales", amount: 120 }], expenses: [{ lineId: "rent", amount: 120 }] },
  personal: null,
};

/** One afternoon's saves, each pressed after the one before is on screen. */
const afternoon: ((app: App["result"]["current"]) => void)[] = [
  (a) => a.create.mutate({ type: "expense", amount: 12.34, date: day(10), categoryId: "food", description: "Lunch" }),
  (a) => a.update.mutate({ transactionId: "coffee", data: { amount: 4.2 } }),
  (a) => a.transfer.mutate({ records: transferRecords({ id: "x1", from: "main", to: "cash", amount: 100, date: day(10), label: "main → cash" }) }),
  (a) => a.deposit.mutate({ data: { goalId: "trip", amount: 50, contributionType: "deposit", date: day(10) }, goalName: "Trip", isGoalTransaction: true }),
  (a) => a.pay.mutate({ bill: a.bills.data!.find((b) => b.id === "power")!, paidDate: day(10) }),
  (a) => a.editPayment.mutate({ paymentId: "p-gym", transactionId: "t-gym", amount: 35 }),
  (a) => a.repay.mutate({ debtId: "nikos", amount: 60, date: day(10), accountId: "" }),
  (a) => a.close.mutate(toZero),
];
const saveAll = async (app: App) => {
  for (const save of afternoon) {
    act(() => save(app.result.current));
    await settle(10);
  }
};
// By hand.
//   spent   12,34 + 4,20 + 80 + 35                                        = 131,54
//   earned  1.000 (the kiosk's day came to 0)                             = 1.000
//   balance 1.000 + 300 − 131,54 − 50 (goal) − 60 (Nikos); transfer 0     = 1.058,46
//   goal 50, owed 300 − 60 = 240
const AFTER = { balance: 1058.46, spent: 131.54, earned: 1000, goal: 50, owed: 240, billsPaid: ["gym 35", "power 80"] };

beforeEach(() => {
  startOfTest(SEED);
  Object.values(toasts).forEach((t) => t.mockReset());
});
afterEach(endOfTest);

describe("saves made after the signal drops", () => {
  it("the start is what the seed says", async () => {
    const app = await openApp();
    const start = { balance: 1386.5, spent: 33.5, earned: 1120, goal: 0, owed: 300, billsPaid: ["gym 30"] };
    expect(figures(app)).toEqual(start);
    expect(onServer()).toEqual(start);
  });

  it("with the connection there all along: the hand-worked figures, on the screen and on the server", async () => {
    const app = await openApp();
    await saveAll(app);
    await settle();
    expect(figures(app)).toEqual(AFTER);
    expect(onServer()).toEqual(AFTER);
  });

  it("the connection returns with the app open: the same figures, every record written once", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    await saveAll(app);
    // On screen already, while the server has heard nothing.
    expect(figures(app)).toEqual(AFTER);
    expect(onServer()).toMatchObject({ balance: 1386.5, owed: 300 });
    act(() => fs.signal(true));
    await allLanded();
    expect(figures(app)).toEqual(AFTER);
    expect(onServer()).toEqual(AFTER);
    expect(fs.state.refused).toEqual([]);
    const sets = fs.state.commits.flat().filter((op) => op.startsWith("set "));
    expect(sets).toHaveLength(new Set(sets).size);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it("the lists old enough to be read again on the way back: no figure moves while the server answers one save after another", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    await saveAll(app);
    expect(figures(app)).toEqual(AFTER);
    vi.setSystemTime(new Date(Date.now() + 10 * 60 * 1000));
    fs.state.ackMs = 30;
    act(() => fs.signal(true));
    while (fs.state.queue.length > 0) {
      await settle(20);
      expect(figures(app)).toEqual(AFTER);
    }
    await allLanded();
    expect(figures(app)).toEqual(AFTER);
    expect(onServer()).toEqual(AFTER);
  });

  it("the app closed offline, opened later with a connection: everything entered is there, once, here and on another device", async () => {
    const app = await openApp();
    const other = { disk: structuredClone(fs.state.disk), cache: structuredClone(fs.state.cache) };
    act(() => fs.signal(false));
    await saveAll(app);
    await closeApp(app);
    fs.state.ackMs = 20;
    act(() => fs.signal(true));
    const again = await openApp();
    expect(figures(again)).toEqual(AFTER);
    await allLanded();
    expect(figures(again)).toEqual(AFTER);
    expect(onServer()).toEqual(AFTER);
    await closeApp(again);
    Object.assign(fs.state, other);
    expect(figures(await openApp())).toEqual(AFTER);
  });

  it("opened again still offline: what was saved shows, so nobody enters it twice", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    await saveAll(app);
    await closeApp(app);
    const again = await openApp();
    expect(figures(again)).toEqual(AFTER);
    act(() => fs.signal(true));
    await allLanded();
    expect(figures(again)).toEqual(AFTER);
    expect(onServer()).toEqual(AFTER);
  });

  it("a repayment saved offline and the app closed: its card money is with it, whatever page is opened next", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => afternoon[6](app.result.current));
    await settle(10);
    await closeApp(app);
    act(() => fs.signal(true));
    const again = await openApp();
    await allLanded();
    // By hand: 1.386,50 − 60 = 1.326,50; owed 300 − 60 = 240.
    expect(figures(again)).toMatchObject({ balance: 1326.5, owed: 240, spent: 33.5 });
    expect(onServer()).toMatchObject({ balance: 1326.5, owed: 240, spent: 33.5 });
  });

  it("a repayment saved offline, the app closed, then corrected still offline: one repayment at the last figure, and its card taken off", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => afternoon[6](app.result.current));
    await settle(10);
    const paymentId = app.result.current.debts.data![0].payments[0].id;
    act(() => app.result.current.editRepayment.mutate({ paymentId, debtId: "nikos", amount: 75.5, date: day(10), accountId: "" }));
    await settle(10);
    // By hand: 1.386,50 − 75,50 = 1.311,00; owed 300 − 75,50 = 224,50.
    expect(figures(app)).toMatchObject({ balance: 1311, owed: 224.5 });
    await closeApp(app);

    const offline = await openApp();
    expect(figures(offline)).toMatchObject({ balance: 1311, owed: 224.5 });
    // No card after all: the money on the main account is as it was, and he is owed less all the same.
    act(() => offline.result.current.editRepayment.mutate({ paymentId, debtId: "nikos", amount: 75.5, date: day(10), accountId: null }));
    await settle(10);
    expect(figures(offline)).toMatchObject({ balance: 1386.5, owed: 224.5 });
    await closeApp(offline);

    act(() => fs.signal(true));
    const online = await openApp();
    await allLanded();
    expect(fs.state.refused).toEqual([]);
    expect(figures(online)).toMatchObject({ balance: 1386.5, owed: 224.5, spent: 33.5 });
    expect(onServer()).toMatchObject({ balance: 1386.5, owed: 224.5, spent: 33.5 });
    expect([...fs.state.server.keys()].filter((path) => path.includes("debtpay_"))).toEqual([]);
  });

  it("a repayment saved offline before the transactions were ever read, the app closed: the next visit to «Χρέη» writes its money", async () => {
    const app = renderHook(() => ({ debts: useDebts(), repay: useRecordRepayment() }), { wrapper });
    await waitFor(() => expect(app.result.current.debts.isSuccess).toBe(true));
    act(() => fs.signal(false));
    act(() => app.result.current.repay.mutate({ debtId: "nikos", amount: 60, date: day(10), accountId: "" }));
    await settle(10);
    await closeApp(app);
    act(() => fs.signal(true));
    const again = await openApp();
    await allLanded();
    // Not known on the way out what the server held of it: he is owed less, and the card says so only after the visit.
    expect(figures(again)).toMatchObject({ balance: 1386.5, owed: 240 });
    renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });
    await allLanded();
    // By hand: 1.386,50 − 60 = 1.326,50; owed 300 − 60 = 240.
    expect(figures(again)).toMatchObject({ balance: 1326.5, owed: 240 });
    expect(onServer()).toMatchObject({ balance: 1326.5, owed: 240 });
  });

  it("a payment is not taken back offline: refused, and still there when the connection returns", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.unpay.mutate({ paymentId: "p-gym", transactionId: "t-gym", covers: undefined }));
    await settle();
    expect(figures(app)).toMatchObject({ balance: 1386.5, billsPaid: ["gym 30"] });
    expect(fs.state.queue).toEqual([]);
    act(() => fs.signal(true));
    await allLanded();
    expect(onServer()).toMatchObject({ balance: 1386.5, billsPaid: ["gym 30"] });
  });
});
