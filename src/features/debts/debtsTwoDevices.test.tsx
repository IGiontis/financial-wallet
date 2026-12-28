import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { allLanded, closeApp, endOfTest, memory, settle, startOfTest, wrapper } from "../../test/queuedApp";
import { fs, type Data } from "../../test/queuedServer";
import { currentBalance } from "../../shared/utils/balance";
import { useTransactions } from "../transactions/hooks/useTransactions";
import type { CreateDebtDTO, DebtWithStatus } from "../../shared/types/IndexTypes";
import { debtKeys, useCreateDebt, useDebts, useDeleteRepayment, useEditDebt, useHealDebtCash, useRecordRepayment, useUpdateDebt } from "./useDebts";

// A debt changed here while another device changed it too, or while a save was refused or still queued: the money on the card
// follows what the debts say. Every figure is worked by hand, on the server and on the screen.

vi.mock("../../firebase/firestoreApi", async () => (await import("../../test/queuedServer")).fs.api);
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../lib/localStore", async () => (await import("../../test/queuedServer")).fs.localStore);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const mine = { userId: "u1", createdAt: day(2026, 11, 10), updatedAt: day(2026, 11, 10) };
const money = (type: string, amount: number, date: Date, debtPart: string, debtPaymentId?: string) => ({ ...mine, type, amount, date, debtId: "nikos", debtPart, accountId: "cash", categoryId: "debt", description: "Nikos", ...(debtPaymentId ? { debtPaymentId } : {}) });
// 300 lent to Nikos from cash, 100 of it back: cash −300 + 100 = −200, and 200 still owed.
const SEED: Record<string, Data> = {
  "users/u1": { id: "u1", currency: "EUR" },
  "debts/nikos": { ...mine, person: "Nikos", direction: "owed_to_me", amount: 300, date: day(2026, 11, 10), accountId: "cash" },
  "debtPayments/p1": { ...mine, debtId: "nikos", amount: 100, date: day(2026, 12, 1), accountId: "cash" },
  "transactions/debt_nikos": money("expense", 300, day(2026, 11, 10), "loan"),
  "transactions/debtpay_p1": money("income", 100, day(2026, 12, 1), "principal", "p1"),
};
const nikos: CreateDebtDTO = { person: "Nikos", direction: "owed_to_me", amount: 300, date: day(2026, 11, 10), accountId: "cash" };

async function openApp() {
  const view = renderHook(() => ({ debts: useDebts(), transactions: useTransactions(), create: useCreateDebt(), edit: useEditDebt(), update: useUpdateDebt(), repay: useRecordRepayment(), remove: useDeleteRepayment() }), { wrapper });
  await waitFor(() => expect(!!view.result.current.debts.data && !!view.result.current.transactions.data).toBe(true));
  await settle();
  return view;
}
type App = Awaited<ReturnType<typeof openApp>>;
const owed = (id = "nikos") => memory.client.getQueryData<DebtWithStatus[]>(debtKeys.all("u1"))!.find((d) => d.id === id)?.remaining;
/** The server's money records, added up here without the app's helpers. */
const records = () => [...fs.state.server].filter(([path]) => path.startsWith("transactions/")).map(([path, data]) => ({ id: path.slice(13), ...data }) as Data & { id: string; amount: number });
const onServer = () => records().reduce((s, tx) => s + (tx.type === "income" ? tx.amount : -tx.amount), 0);
const onScreen = (app: App) => currentBalance(app.result.current.transactions.data!);
const ids = () => records().map((tx) => tx.id).sort();
const tick = (minutes: number) => vi.setSystemTime(new Date(Date.now() + minutes * 60_000));

beforeEach(() => {
  startOfTest(SEED);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(endOfTest);

describe("money of a repayment that is not there", () => {
  it("deleted on another device, then the debt corrected here from the old list: its money stays deleted", async () => {
    const app = await openApp();
    tick(5);
    fs.elsewhere({ "debtPayments/p1": null, "transactions/debtpay_p1": null });
    tick(1);
    await act(() => app.result.current.update.mutateAsync({ debtId: "nikos", data: { notes: "x" } }));
    await allLanded();
    // Cash −300, owed 300.
    expect(owed()).toBe(300);
    expect(ids()).toEqual(["debt_nikos"]);
    expect([onServer(), onScreen(app)]).toEqual([-300, -300]);
  });

  it("refused by the server while the next one, already pressed, is accepted: only the accepted one moves money", async () => {
    const app = await openApp();
    fs.state.ackMs = 40;
    act(() => app.result.current.repay.mutate({ debtId: "nikos", amount: 50, date: day(2027, 1, 10), accountId: "cash" }));
    await settle(10);
    const first = fs.state.queue[0].ops[0].path;
    fs.state.refuse = (names) => names.includes(`set ${first}`);
    act(() => app.result.current.repay.mutate({ debtId: "nikos", amount: 20, date: day(2027, 1, 11), accountId: "cash" }));
    await allLanded();
    // −200 + 20 = −180; owed 300 − 100 − 20 = 180.
    expect(owed()).toBe(180);
    expect([onServer(), onScreen(app)]).toEqual([-180, -180]);
  });

  it("deleted here, and a new one recorded while the debts are read again: the deleted one's money goes", async () => {
    const app = await openApp();
    // The read after the delete takes a moment, and the new save starts inside it.
    const { getDocs } = fs.api;
    let slow = true;
    vi.spyOn(fs.api, "getDocs").mockImplementation(async (q) => {
      if (slow) await new Promise((r) => setTimeout(r, 40));
      return getDocs(q);
    });
    act(() => app.result.current.remove.mutate({ paymentId: "p1", debtId: "nikos" }));
    await act(() => vi.waitUntil(() => fs.state.commits.length > 0 && memory.client.isFetching() > 0, { interval: 1 }));
    act(() => app.result.current.repay.mutate({ debtId: "nikos", amount: 20, date: day(2027, 1, 11), accountId: "cash" }));
    slow = false;
    await allLanded();
    // Cash −300 + 20 = −280, and as much still owed.
    expect(owed()).toBe(280);
    expect([onServer(), onScreen(app)]).toEqual([-280, -280]);
  });

  it("a new debt refused, its repayment accepted: neither leaves money on the card", async () => {
    const app = await openApp();
    fs.state.ackMs = 40;
    fs.state.refuse = (names) => names.some((op) => op.startsWith("set debts/"));
    act(() => app.result.current.create.mutate({ person: "Maria", direction: "owed_by_me", amount: 250, date: day(2027, 1, 5), accountId: "cash" }));
    await settle(10);
    const id = app.result.current.debts.data!.find((d) => d.person === "Maria")!.id;
    act(() => app.result.current.repay.mutate({ debtId: id, amount: 50, date: day(2027, 1, 10), accountId: "cash" }));
    await allLanded();
    expect([onServer(), onScreen(app)]).toEqual([-200, -200]);
  });
});

describe("money of a debt deleted on another device", () => {
  it("deleted as a mistake, then a repayment recorded here from the old list: the loan's money does not come back", async () => {
    const app = await openApp();
    tick(5);
    fs.elsewhere({ "debtPayments/p1": null, "debts/nikos": null, "transactions/debt_nikos": null, "transactions/debtpay_p1": null });
    tick(1);
    await act(() => app.result.current.repay.mutateAsync({ debtId: "nikos", amount: 50, date: day(2027, 1, 10), accountId: "cash" }).catch(() => {}));
    await allLanded();
    expect(ids()).toEqual([]);
    expect(onServer()).toBe(0);
  });

  it("deleted from «Αρχείο» with its money kept: a repayment recorded here leaves the kept records as they were, at the next visit too", async () => {
    const app = await openApp();
    tick(5);
    // Nikos gave the last 200, the debt closed, and was deleted with its money kept. Cash −300 + 100 + 200 = 0.
    fs.elsewhere({
      "debts/nikos": null,
      "debtPayments/p1": null,
      "transactions/debt_nikos": { debtKept: true },
      "transactions/debtpay_p1": { debtKept: true },
      "transactions/debtpay_p2": { ...money("income", 200, day(2027, 1, 9), "principal", "p2"), debtKept: true },
    });
    tick(1);
    await act(() => app.result.current.repay.mutateAsync({ debtId: "nikos", amount: 200, date: day(2027, 1, 9), accountId: "cash" }).catch(() => {}));
    await allLanded();
    expect.soft(records().filter((tx) => tx.debtKept).map((tx) => tx.id).sort()).toEqual(["debt_nikos", "debtpay_p1", "debtpay_p2"]);
    expect.soft(onServer()).toBe(0);
    await closeApp(app);
    await openApp();
    renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });
    await allLanded();
    expect.soft(ids()).toEqual(["debt_nikos", "debtpay_p1", "debtpay_p2"]);
    expect(onServer()).toBe(0);
  });

  it("deleted with its money kept just after a save here landed, before the debts are read again: the money stays", async () => {
    const app = await openApp();
    const { getDoc } = fs.api;
    let landed = false;
    vi.spyOn(fs.api, "getDoc").mockImplementation(async (ref) => {
      if (!landed && fs.state.commits.length > 0) {
        landed = true;
        tick(1);
        fs.elsewhere({ "debts/nikos": null, "debtPayments/p1": null, "transactions/debt_nikos": { debtKept: true }, "transactions/debtpay_p1": { debtKept: true } });
      }
      return getDoc(ref);
    });
    await act(() => app.result.current.edit.mutateAsync({ debtId: "nikos", data: { ...nikos, amount: 290 } }));
    await allLanded();
    expect(landed).toBe(true);
    expect(ids()).toEqual(["debt_nikos", "debtpay_p1"]);
    // −290 + 100.
    expect(onServer()).toBe(-190);
  });
});

describe("a save made offline from a list another device has changed since", () => {
  it("writes its own money alone: the loan the other device corrected stays corrected, before any visit to the debts", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    fs.elsewhere({ "debts/nikos": { amount: 280 }, "transactions/debt_nikos": { amount: 280 } });
    act(() => app.result.current.repay.mutate({ debtId: "nikos", amount: 50, date: day(2027, 1, 10), accountId: "cash" }));
    await settle();
    await closeApp(app);
    act(() => fs.signal(true));
    await openApp();
    await allLanded();
    // −280 + 100 + 50 = −130, and as much still owed.
    expect(onServer()).toBe(-130);
    expect(owed()).toBe(130);
  });

  it("a repayment the other device deleted does not come back", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    fs.elsewhere({ "debtPayments/p1": null, "transactions/debtpay_p1": null });
    act(() => app.result.current.repay.mutate({ debtId: "nikos", amount: 50, date: day(2027, 1, 10), accountId: "cash" }));
    await settle();
    await closeApp(app);
    act(() => fs.signal(true));
    await openApp();
    await allLanded();
    // −300 + 50 = −250.
    expect(onServer()).toBe(-250);
    expect(owed()).toBe(250);
  });
});

describe("saves made offline that take a card off", () => {
  const cardOff = { debtId: "nikos", data: { ...nikos, accountId: undefined } };

  it("opened again still offline: the record it took off is not back in the balance", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.edit.mutate(cardOff));
    await settle();
    // Only the 100 he gave back is left on cash.
    expect(onScreen(app)).toBe(100);
    await closeApp(app);
    const again = await openApp();
    expect(again.result.current.debts.data![0].accountId).toBeUndefined();
    expect(onScreen(again)).toBe(100);
  });

  it("opened again still offline, a repayment recorded, closed and opened with a connection: the repayment is not lost", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.edit.mutate(cardOff));
    await settle();
    await closeApp(app);
    const again = await openApp();
    act(() => again.result.current.repay.mutate({ debtId: "nikos", amount: 50, date: day(2027, 1, 10), accountId: "cash" }));
    await settle();
    await closeApp(again);
    act(() => fs.signal(true));
    const last = await openApp();
    await allLanded();
    // Owed 300 − 100 − 50 = 150; cash 100 + 50 = 150.
    expect(fs.state.refused).toEqual([]);
    expect(owed()).toBe(150);
    expect([onServer(), onScreen(last)]).toEqual([150, 150]);
  });

  it("its record already deleted on another device, the app closed: the correction itself is not lost", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.edit.mutate({ debtId: "nikos", data: { ...nikos, amount: 280, accountId: undefined } }));
    await settle();
    await closeApp(app);
    fs.elsewhere({ "transactions/debt_nikos": null, "debts/nikos": { accountId: undefined } });
    act(() => fs.signal(true));
    await openApp();
    await allLanded();
    // Owed 280 − 100 = 180.
    expect(owed()).toBe(180);
  });

  it("its record already deleted on another device, corrected twice: the later figure stays", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.edit.mutate({ debtId: "nikos", data: { ...nikos, amount: 280, accountId: undefined } }));
    await settle();
    act(() => app.result.current.edit.mutate({ debtId: "nikos", data: { ...nikos, amount: 285, accountId: undefined } }));
    await settle();
    fs.elsewhere({ "transactions/debt_nikos": null });
    act(() => fs.signal(true));
    await allLanded();
    expect(fs.state.server.get("debts/nikos")!.amount).toBe(285);
    expect(owed()).toBe(185);
  });
});
