import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enterDemo, exitDemo } from "../../demo/demoMode";
import { deleteDoc, doc, memoryCollection, resetMemoryFirestore, setDoc, updateDoc } from "../../demo/memoryFirestore";
import { isEarning, isSpending } from "../../shared/utils/moneyModel";
import { firestoreToDate, toISODay } from "../../shared/utils/dates";
import { investmentKeys, useAllContributions } from "../budget/useInvestments";
import { transactionKeys, useTransactions } from "../transactions/hooks/useTransactions";
import { gapNewId, useSaveGapRecords } from "../accounts/useGapRecords";
import { DEBT_CATEGORY_ID } from "../../shared/utils/categories";
import { debtCashDrift } from "./debtCash";
import { deleteClosedDebts } from "../../firebase/firestore";
import { payableTogether, payManyWrites, splitPayment } from "./payMany";
import type { CreateDebtDTO, DebtWithStatus, InvestmentContribution, Transaction } from "../../shared/types/IndexTypes";
import {
  debtKeys,
  useCreateDebt,
  useDebts,
  useDeleteClosedDebts,
  useDeleteDebt,
  useDeleteRepayment,
  useEditDebt,
  useHealDebtCash,
  useRecordRepayment,
  useUpdateDebt,
  useUpdateRepayment,
} from "./useDebts";

// The hooks run over the real data layer and an in-memory server that refuses, as the live rules do, a batch that names a missing
// document. Every figure is worked out by hand and read twice: from the lists the device holds and from the server's documents.

const server = vi.hoisted(() => ({
  /** Every write that reached the server, as the documents it named; the user document's log aside. */
  writes: [] as string[][],
  /** The same as they are sent, answered or not. */
  sent: [] as string[][],
  /** While set, the server has not answered yet. */
  gate: undefined as Promise<void> | undefined,
  refuse: undefined as ((ops: string[]) => boolean) | undefined,
}));

vi.mock("../../demo/memoryFirestore", async (original) => {
  const real = await original<typeof import("../../demo/memoryFirestore")>();
  const denied = () => Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
  const send = async (all: string[], go: () => Promise<void>) => {
    // The deletion log travels in the same batch; its own tests are in `firebase/syncFaults.test.ts`.
    const ops = all.filter((op) => !op.includes(" users/"));
    if (ops.length === 0) return go();
    server.sent.push(ops);
    await server.gate;
    const missing = ops.some((op) => {
      const [kind, path] = op.split(" ");
      const [col, id] = path.split("/");
      return kind === "delete" && !(id in real.memoryCollection(col));
    });
    if (missing || server.refuse?.(ops)) throw denied();
    server.writes.push(ops);
    await go();
  };
  type Ref = { path: string };
  return {
    ...real,
    getDoc: async (ref: Ref) => {
      const snap = await real.getDoc(ref);
      if (!snap.exists() && !ref.path.startsWith("users/")) throw denied();
      return snap;
    },
    setDoc: (ref: Ref, data: unknown) => send([`set ${ref.path}`], () => real.setDoc(ref, data)),
    updateDoc: (ref: Ref, ...rest: [unknown, ...unknown[]]) => send([`update ${ref.path}`], () => real.updateDoc(ref, ...rest)),
    deleteDoc: (ref: Ref) => send([`delete ${ref.path}`], () => real.deleteDoc(ref)),
    writeBatch: () => {
      const batch = real.writeBatch();
      const ops: string[] = [];
      return {
        set: (ref: Ref, data: unknown) => (ops.push(`set ${ref.path}`), batch.set(ref, data)),
        update: (ref: Ref, ...data: [unknown]) => (ops.push(`update ${ref.path}`), batch.update(ref, ...data)),
        delete: (ref: Ref) => (ops.push(`delete ${ref.path}`), batch.delete(ref)),
        commit: () => send(ops, () => batch.commit()),
      };
    },
  };
});
vi.mock("firebase/firestore", () => ({ Timestamp: class Timestamp {} }));
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
const toasts = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn(), success: vi.fn() }));
vi.mock("react-toastify", () => ({ toast: toasts }));

const NOW = new Date(2027, 0, 15, 12);
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const stamp = { createdAt: day(2026, 9, 1), updatedAt: day(2026, 9, 1) };
const cash = (type: "income" | "expense", amount: number, date: Date, debtId: string, debtPart: string, accountId: string, debtPaymentId?: string) => ({
  userId: "u1", type, amount, date, debtId, debtPart, accountId, categoryId: debtPart === "interest" ? "debt-interest" : "debt", description: "x", ...(debtPaymentId ? { debtPaymentId } : {}), ...stamp,
});

// The bank's loan: 10.000 at 7,3 % a year is 0,02 % a day (7,3 / 365), so 2,00 a day on 10.000.
//   1 Oct, 30 days: interest 10.000 × 0,0002 × 30 = 60,00 → 440,00 off, 9.560,00 owed
//   31 Oct, 30 days: interest 9.560 × 0,006 = 57,36 → 442,64 off, 9.117,36 owed
// And 300 lent to Nikos in cash, and a coffee no debt has anything to do with.
const SEED = () => ({
  users: { u1: { id: "u1", currency: "EUR" } },
  debts: {
    loan: { userId: "u1", person: "Bank", direction: "owed_by_me", amount: 10000, interestRate: 7.3, termMonths: 60, date: day(2026, 9, 1), accountId: "eurobank", ...stamp },
    nikos: { userId: "u1", person: "Nikos", direction: "owed_to_me", amount: 300, date: day(2026, 11, 10), accountId: "cash", ...stamp },
  },
  debtPayments: {
    p1: { userId: "u1", debtId: "loan", amount: 500, date: day(2026, 10, 1), accountId: "eurobank", ...stamp },
    p2: { userId: "u1", debtId: "loan", amount: 500, date: day(2026, 10, 31), accountId: "eurobank", ...stamp },
  },
  transactions: {
    debt_loan: cash("income", 10000, day(2026, 9, 1), "loan", "loan", "eurobank"),
    debtpay_p1: cash("expense", 440, day(2026, 10, 1), "loan", "principal", "eurobank", "p1"),
    debtint_p1: cash("expense", 60, day(2026, 10, 1), "loan", "interest", "eurobank", "p1"),
    debtpay_p2: cash("expense", 442.64, day(2026, 10, 31), "loan", "principal", "eurobank", "p2"),
    debtint_p2: cash("expense", 57.36, day(2026, 10, 31), "loan", "interest", "eurobank", "p2"),
    debt_nikos: cash("expense", 300, day(2026, 11, 10), "nikos", "loan", "cash"),
    coffee: { userId: "u1", type: "expense", amount: 3.5, date: day(2026, 12, 1), accountId: "cash", categoryId: "food", description: "Coffee", ...stamp },
  },
});
// By hand: Eurobank 10.000 − 500 − 500; cash −300 − 3,50.
const START = { eurobank: 9000, cash: -303.5 };

type Row = Pick<Transaction, "id" | "type" | "amount" | "accountId" | "date" | "debtPart"> & { debtKept?: boolean };
const cents = (n: number) => Math.round(n * 100) / 100;

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

const held = <T,>(key: readonly unknown[]) => client.getQueryData<T[]>(key) ?? [];
const onScreen = () => held<Transaction>(transactionKeys.all("u1"));
const debtOnScreen = (id: string) => held<DebtWithStatus>(debtKeys.all("u1")).find((d) => d.id === id);
const stored = (col: string) => Object.entries(memoryCollection(col)).map(([id, data]) => ({ id, ...data }));
/** The money as a list of facts, so two lists can be held side by side. */
const facts = (rows: unknown[]) => (rows as Row[]).map((r) => `${r.id} ${r.type} ${r.amount} ${r.accountId ?? "-"} ${toISODay(firestoreToDate(r.date))} ${r.debtPart ?? "-"}${r.debtKept ? " kept" : ""}`).sort();
/** What each card or cash moved by: the records' own signs added up, record by record. */
const moved = (rows: unknown[]) => {
  const by: Record<string, number> = {};
  for (const r of rows as Row[]) by[r.accountId ?? "main"] = cents((by[r.accountId ?? "main"] ?? 0) + (r.type === "income" ? r.amount : -r.amount));
  return by;
};
const amountOf = (id: string) => onScreen().find((r) => r.id === id)?.amount;
const logged = () => Object.keys((memoryCollection("users").u1.syncDeletes as object | undefined) ?? {}).map((k) => k.replace("__", "/")).sort();

/** The screen and the server say the same money, and it is this much on each card. */
const bothSay = (balances: Record<string, number>) => {
  expect(moved(onScreen())).toEqual(balances);
  expect(moved(stored("transactions"))).toEqual(balances);
  expect(facts(onScreen())).toEqual(facts(stored("transactions")));
};

/** The server keeps what it is sent until `answer` is called. */
const holdServer = () => {
  let answer!: () => void;
  server.gate = new Promise((resolve) => (answer = resolve));
  return () => act(async () => { answer(); server.gate = undefined; await new Promise((r) => setTimeout(r, 30)); });
};
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

async function mount<T>(hook: () => T) {
  const view = renderHook(() => ({ debts: useDebts(), transactions: useTransactions(), contributions: useAllContributions(), action: hook() }), { wrapper });
  await waitFor(() => expect(view.result.current.debts.isSuccess && view.result.current.transactions.isSuccess && view.result.current.contributions.isSuccess).toBe(true));
  return { ...view, action: () => view.result.current.action };
}

beforeAll(() => enterDemo());
afterAll(() => exitDemo());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.values(toasts).forEach((t) => t.mockReset());
  resetMemoryFirestore(SEED());
  Object.assign(server, { writes: [], sent: [], gate: undefined, refuse: undefined });
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the seed itself", () => {
  it("is what the debts say: nothing drifted, and each card at its hand-worked sum", async () => {
    await mount(useCreateDebt);
    bothSay(START);
    // 9.117,36 on 31 Oct, then 76 days to 15 January: 9.117,36 × 0,0152 = 138,58.
    expect(debtOnScreen("loan")).toMatchObject({ paid: 1000, remaining: cents(9117.36 + 138.58), isSettled: false });
    expect(debtOnScreen("nikos")).toMatchObject({ paid: 0, remaining: 300 });
  });
});

describe("a new debt", () => {
  const maria: CreateDebtDTO = { person: "Maria", direction: "owed_by_me", amount: 250.1, date: day(2026, 12, 31), accountId: "cash" };

  it("is on screen with its money before the server answers, and then stored exactly so", async () => {
    const { action } = await mount(useCreateDebt);
    const answer = holdServer();
    act(() => action().mutate(maria));
    await waitFor(() => expect(held<DebtWithStatus>(debtKeys.all("u1"))).toHaveLength(3));
    const id = held<DebtWithStatus>(debtKeys.all("u1")).find((d) => d.person === "Maria")!.id;
    await waitFor(() => expect(amountOf(`debt_${id}`)).toBe(250.1));
    // Cash: −303,50 + 250,10 = −53,40. Nothing is on the server yet.
    expect(moved(onScreen())).toEqual({ eurobank: 9000, cash: -53.4 });
    expect(stored("debts")).toHaveLength(2);
    const shown = facts(onScreen());

    await answer();
    expect(server.writes).toEqual([[`set debts/${id}`, `set transactions/debt_${id}`]]);
    bothSay({ eurobank: 9000, cash: -53.4 });
    expect(facts(onScreen())).toEqual(shown);
    expect(debtOnScreen(id)).toMatchObject({ remaining: 250.1, paid: 0 });
    // Borrowed money is neither earned nor spent.
    const record = onScreen().find((r) => r.id === `debt_${id}`)!;
    expect([isEarning(record), isSpending(record)]).toEqual([false, false]);
  });

  it("that moved no money writes the debt alone", async () => {
    const { action } = await mount(useCreateDebt);
    await act(() => action().mutateAsync({ ...maria, accountId: undefined }));
    expect(server.writes.flat().filter((w) => w.includes("transactions/"))).toEqual([]);
    expect(held<DebtWithStatus>(debtKeys.all("u1")).find((d) => d.person === "Maria")?.remaining).toBe(250.1);
    bothSay(START);
  });

  it("refused: both lists as they were, nothing stored, and it is said", async () => {
    const { action } = await mount(useCreateDebt);
    server.refuse = () => true;
    await act(() => action().mutateAsync(maria).catch(() => {}));
    await settle();
    expect(held(debtKeys.all("u1"))).toHaveLength(2);
    expect(stored("debts")).toHaveLength(2);
    bothSay(START);
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });

  it("whose money is refused is not saved either: never the one without the other", async () => {
    const { action } = await mount(useCreateDebt);
    server.refuse = (ops) => ops.some((op) => op.includes("transactions/"));
    await act(() => action().mutateAsync(maria).catch(() => {}));
    await settle();
    expect(toasts.error).toHaveBeenCalledTimes(1);
    expect(stored("debts")).toHaveLength(2);
    expect(held<DebtWithStatus>(debtKeys.all("u1"))).toHaveLength(2);
    bothSay(START);
  });
});

describe("correcting a debt", () => {
  const nikos: CreateDebtDTO = { person: "Nikos", direction: "owed_to_me", amount: 300, date: day(2026, 11, 10), accountId: "cash" };

  it("moves its one record to the new amount and card — never a second one", async () => {
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", data: { ...nikos, amount: 280.45, accountId: "eurobank" } }));
    // Eurobank 9.000 − 280,45 = 8.719,55; cash back to the coffee alone.
    const after = { eurobank: 8719.55, cash: -3.5 };
    await waitFor(() => expect(moved(onScreen())).toEqual(after));
    expect(moved(stored("transactions"))).toEqual(START);
    await answer();
    bothSay(after);
    expect(server.writes).toEqual([["update debts/nikos", "set transactions/debt_nikos"]]);
    expect(debtOnScreen("nikos")?.remaining).toBe(280.45);
  });

  const cardOff = { debtId: "nikos", data: { ...nikos, accountId: undefined } };

  it("taking the card off takes its record off the screen; what is owed stays", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync(cardOff));
    expect(memoryCollection("debts").nikos).not.toHaveProperty("accountId");
    expect(debtOnScreen("nikos")).toMatchObject({ remaining: 300 });
    expect(moved(onScreen())).toEqual({ eurobank: 9000, cash: -3.5 });
  });

  it("taking the card off deletes its record on the server too", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync(cardOff));
    expect(moved(stored("transactions"))).toEqual({ eurobank: 9000, cash: -3.5 });
  });

  it("the record left behind comes back with the next read, and the next Debts visit takes it out", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync(cardOff));
    await act(() => client.refetchQueries({ queryKey: transactionKeys.all("u1") }));
    renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });
    await waitFor(() => expect(memoryCollection("transactions")).not.toHaveProperty("debt_nikos"));
    await settle();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });

  const interestOff = { debtId: "loan", data: { person: "Bank", direction: "owed_by_me" as const, amount: 10000, date: day(2026, 9, 1), accountId: "eurobank" } };

  it("switching the interest off deletes the interest records on the server", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync(interestOff));
    expect(moved(stored("transactions"))).toEqual(START);
  });

  it("switching the interest off turns every repayment into the debt alone, on screen", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync(interestOff));
    // 10.000 − 500 − 500, no interest: the card is where it was, the records are not.
    expect(debtOnScreen("loan")?.remaining).toBe(9000);
    expect([amountOf("debtpay_p1"), amountOf("debtpay_p2")]).toEqual([500, 500]);
    expect([amountOf("debtint_p1"), amountOf("debtint_p2")]).toEqual([undefined, undefined]);
    expect(moved(onScreen())).toEqual(START);
  });

  it("saved with nothing changed writes nothing", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...nikos } }));
    await settle();
    expect(server.writes).toEqual([]);
  });

  it("refused: the old amount, card and record come back", async () => {
    const { action } = await mount(useEditDebt);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...nikos, amount: 1 } }).catch(() => {}));
    await settle();
    expect(debtOnScreen("nikos")?.remaining).toBe(300);
    bothSay(START);
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });

  it("from the main account to «no money moved» takes its record out", async () => {
    const seed = SEED();
    seed.debts.nikos.accountId = "";
    resetMemoryFirestore(seed);
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...nikos, accountId: undefined } }));
    await settle();
    expect(amountOf("debt_nikos")).toBeUndefined();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });

  it("from «no money moved» to the main account writes its record", async () => {
    const seed = SEED();
    delete (seed.debts.nikos as { accountId?: string }).accountId;
    delete (seed.transactions as { debt_nikos?: unknown }).debt_nikos;
    resetMemoryFirestore(seed);
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...nikos, accountId: "" } }));
    await settle();
    bothSay({ eurobank: 9000, cash: -3.5, main: -300 });
  });

  it("the card taken off and put back leaves one record on the server, and off again takes it out", async () => {
    const { action } = await mount(useEditDebt);
    await act(() => action().mutateAsync(cardOff));
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...nikos } }));
    await settle();
    bothSay(START);
    await act(() => action().mutateAsync(cardOff));
    await settle();
    bothSay({ eurobank: 9000, cash: -3.5 });
    expect(toasts.warning).not.toHaveBeenCalled();
  });

  it("two corrections in flight at once delete the record once, and neither is refused", async () => {
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    act(() => {
      action().mutate(cardOff);
      action().mutate({ debtId: "nikos", data: { ...nikos, accountId: undefined, amount: 250 } });
    });
    await settle();
    await answer();
    await settle();
    expect(server.writes.flat().filter((op) => op === "delete transactions/debt_nikos")).toHaveLength(1);
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });

  it("the card taken off and refused: a later save deletes nothing", async () => {
    const { action } = await mount(useEditDebt);
    server.refuse = () => true;
    await act(() => action().mutateAsync(cardOff).catch(() => {}));
    await settle();
    server.refuse = undefined;
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...nikos, amount: 280 } }));
    await settle();
    bothSay({ eurobank: 9000, cash: -283.5 });
  });
});

describe("forgiving a debt", () => {
  it("settles it without moving a cent, and taking it back opens it again", async () => {
    const { action } = await mount(useUpdateDebt);
    await act(() => action().mutateAsync({ debtId: "nikos", data: { forgiven: { date: NOW, amount: 300 } } }));
    expect(debtOnScreen("nikos")).toMatchObject({ remaining: 0, isSettled: true, paid: 0 });
    bothSay(START);
    await act(() => action().mutateAsync({ debtId: "nikos", data: { forgiven: null } }));
    expect(debtOnScreen("nikos")).toMatchObject({ remaining: 300, isSettled: false });
    expect(memoryCollection("debts").nikos).not.toHaveProperty("forgiven");
    bothSay(START);
  });

  it("refused: still open, at what it was", async () => {
    const { action } = await mount(useUpdateDebt);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ debtId: "nikos", data: { forgiven: { date: NOW, amount: 300 } } }).catch(() => {}));
    await settle();
    expect(debtOnScreen("nikos")).toMatchObject({ remaining: 300, isSettled: false });
  });
});

describe("a repayment", () => {
  it("between people is all debt: what is left, and the cash it came into", async () => {
    const { action } = await mount(useRecordRepayment);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", amount: 120.05, date: day(2027, 1, 2), accountId: "cash" }));
    // 300 − 120,05 = 179,95 left; cash −303,50 + 120,05 = −183,45.
    await waitFor(() => expect(moved(onScreen())).toEqual({ eurobank: 9000, cash: -183.45 }));
    expect(debtOnScreen("nikos")).toMatchObject({ paid: 120.05, remaining: 179.95 });
    expect(stored("debtPayments")).toHaveLength(2);
    await answer();
    bothSay({ eurobank: 9000, cash: -183.45 });
    const id = debtOnScreen("nikos")!.payments[0].id;
    expect(server.writes).toEqual([[`set debtPayments/${id}`, "update debts/nikos", `set transactions/debtpay_${id}`]]);
    expect(onScreen().find((r) => r.id === `debtint_${id}`)).toBeUndefined();
    expect(isEarning(onScreen().find((r) => r.id === `debtpay_${id}`)!)).toBe(false);
  });

  it("on a loan, across the new year, splits into the interest it met and the debt", async () => {
    const { action } = await mount(useRecordRepayment);
    await act(() => action().mutateAsync({ debtId: "loan", amount: 500, date: day(2027, 1, 9), accountId: "eurobank" }));
    const id = debtOnScreen("loan")!.payments[0].id;
    // 31 Oct → 9 Jan is 70 days: 9.117,36 × 0,0002 × 70 = 127,64304 interest, 372,36 off.
    expect([amountOf(`debtint_${id}`), amountOf(`debtpay_${id}`)]).toEqual([127.64, 372.36]);
    expect(127.64 + 372.36).toBe(500);
    // 9.117,36 + 127,64304 − 500 = 8.745,00304, then 6 days: × 1,0012 = 8.755,50.
    expect(debtOnScreen("loan")).toMatchObject({ paid: 1500, remaining: 8755.5 });
    bothSay({ ...START, eurobank: 8500 });
    // Only the interest is spending: 60 + 57,36 + 127,64.
    const spent = onScreen().filter((r) => r.debtId === "loan" && isSpending(r)).reduce((s, r) => s + r.amount, 0);
    expect(cents(spent)).toBe(245);
  });

  it("refused: not on the debt, not on the card", async () => {
    const { action } = await mount(useRecordRepayment);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ debtId: "nikos", amount: 300, date: NOW, accountId: "cash" }).catch(() => {}));
    await settle();
    expect(debtOnScreen("nikos")).toMatchObject({ paid: 0, remaining: 300, isSettled: false });
    bothSay(START);
  });
});

describe("one payment over many debts", () => {
  // Three more, all into Eurobank: 9.000 + 50 + 420 + 800 = 10.270.
  const OWED = { market: 50, tyres: 420, rent: 800 };
  const BEFORE = { ...START, eurobank: 10270 };
  const NEW_YEAR = day(2027, 1, 1);
  const seedThree = () => {
    const seed = SEED() as { debts: Record<string, unknown>; transactions: Record<string, unknown> };
    for (const [id, amount] of Object.entries(OWED)) {
      seed.debts[id] = { userId: "u1", person: "Piraeus", direction: "owed_by_me", label: id, amount, date: day(2026, 11, 2), accountId: "eurobank", ...stamp };
      // Named as the app writes it: a single repayment writes this row again.
      seed.transactions[`debt_${id}`] = { ...cash("income", amount, day(2026, 11, 2), id, "loan", "eurobank"), description: id, categoryId: DEBT_CATEGORY_ID };
    }
    resetMemoryFirestore(seed as Parameters<typeof resetMemoryFirestore>[0]);
  };
  beforeEach(seedThree);

  const writesOf = (amount: number) => {
    const theirs = held<DebtWithStatus>(debtKeys.all("u1")).filter((d) => d.person === "Piraeus");
    return payManyWrites(splitPayment(payableTogether(theirs), amount).shares, { date: NEW_YEAR, accountId: "eurobank" }, () => gapNewId("debtPayments"));
  };
  const left = () => Object.fromEntries(Object.keys(OWED).map((id) => [id, debtOnScreen(id)?.remaining]));
  /** What the server holds of the three, but for ids and the hour it was written. */
  const kept = () => {
    const mine = (row: object) => Object.keys(OWED).includes((row as { debtId?: string }).debtId ?? "");
    const plain = (row: object) => JSON.stringify(Object.entries(row).filter(([k]) => !["id", "createdAt", "updatedAt", "debtPaymentId"].includes(k)).sort());
    return { payments: stored("debtPayments").filter(mine).map(plain).sort(), money: stored("transactions").filter(mine).map(plain).sort() };
  };

  it("720 over 50 · 420 · 800, in one batch: on screen at once, then stored exactly so", async () => {
    const { action } = await mount(useSaveGapRecords);
    bothSay(BEFORE);
    const answer = holdServer();
    const writes = writesOf(720);
    act(() => action().mutate(writes));
    // 10.270 − 720 = 9.550. 800 − (720 − 50 − 420) = 550.
    await waitFor(() => expect(moved(onScreen())).toEqual({ ...START, eurobank: 9550 }));
    expect(left()).toEqual({ market: 0, tyres: 0, rent: 550 });
    expect(moved(stored("transactions"))).toEqual(BEFORE);

    await answer();
    const ids = writes.payments.map((p) => p.id);
    const debts = writes.payments.map((p) => `update debts/${p.data.debtId}`);
    expect(server.writes).toEqual([[...ids.map((id) => `set debtPayments/${id}`), ...debts, ...ids.map((id) => `set transactions/debtpay_${id}`)]]);
    bothSay({ ...START, eurobank: 9550 });
    expect(left()).toEqual({ market: 0, tyres: 0, rent: 550 });
    // The same 720 a third way: the repayments the server holds.
    expect(cents(stored("debtPayments").filter((p) => ids.includes(p.id)).reduce((sum, p) => sum + (p as unknown as { amount: number }).amount, 0))).toBe(720);
    // Money borrowed and given back is not spending.
    expect(onScreen().filter((r) => ids.includes(r.debtPaymentId ?? "") && isSpending(r))).toEqual([]);
  });

  it("leaves what three repayments, one by one, would have left", async () => {
    const { action, unmount } = await mount(useSaveGapRecords);
    await act(() => action().mutateAsync(writesOf(720)));
    const together = kept();
    expect(together.payments).toHaveLength(3);
    unmount();

    seedThree();
    client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } });
    const one = await mount(useRecordRepayment);
    for (const [debtId, amount] of [["market", 50], ["tyres", 420], ["rent", 250]] as const) await act(() => one.action().mutateAsync({ debtId, amount, date: NEW_YEAR, accountId: "eurobank" }));
    expect(kept()).toEqual(together);
  });

  it("refused: every debt, repayment and card as it was", async () => {
    const { action } = await mount(useSaveGapRecords);
    server.refuse = () => true;
    await act(() => action().mutateAsync(writesOf(720)).catch(() => {}));
    await settle();
    expect(left()).toEqual(OWED);
    expect(stored("debtPayments")).toHaveLength(2);
    bothSay(BEFORE);
  });

  it("one of them taken back: that debt opens again, the other two stay paid", async () => {
    const { action } = await mount(() => ({ save: useSaveGapRecords(), remove: useDeleteRepayment() }));
    const writes = writesOf(720);
    await act(() => action().save.mutateAsync(writes));
    const { id } = writes.payments.find((p) => p.data.debtId === "tyres")!;
    await act(() => action().remove.mutateAsync({ paymentId: id, debtId: "tyres" }));
    expect(left()).toEqual({ market: 0, tyres: 420, rent: 550 });
    // 9.550 + 420.
    bothSay({ ...START, eurobank: 9970 });
    expect(toasts.warning).not.toHaveBeenCalled();
  });

  it("leaves nothing for the next visit to put right, and the debt's next repayment goes on from it", async () => {
    const { action } = await mount(() => ({ save: useSaveGapRecords(), record: useRecordRepayment() }));
    await act(() => action().save.mutateAsync(writesOf(720)));
    await settle();
    expect(debtCashDrift(held<DebtWithStatus>(debtKeys.all("u1")), onScreen())).toEqual({ records: [], remove: [] });
    await act(() => action().record.mutateAsync({ debtId: "rent", amount: 50, date: NOW, accountId: "eurobank" }));
    expect(left().rent).toBe(500);
    bothSay({ ...START, eurobank: 9500 });
  });
});

describe("correcting a repayment", () => {
  const p1 = { paymentId: "p1", debtId: "loan", amount: 500, date: day(2026, 10, 1), accountId: "eurobank" };

  it("reworks the later one's interest too, on screen at once as the server will hold it", async () => {
    const { action } = await mount(useUpdateRepayment);
    const answer = holdServer();
    act(() => action().mutate({ ...p1, amount: 1000 }));
    // p1: 60 interest, 940 off → 9.060. p2: 9.060 × 0,006 = 54,36 interest, 445,64 off → 8.614,36.
    await waitFor(() => expect(amountOf("debtpay_p1")).toBe(940));
    const parts = () => ["debtint_p1", "debtpay_p1", "debtint_p2", "debtpay_p2"].map(amountOf);
    expect(parts()).toEqual([60, 940, 54.36, 445.64]);
    expect(moved(onScreen())).toEqual({ ...START, eurobank: 8500 });
    await answer();
    expect(parts()).toEqual([60, 940, 54.36, 445.64]);
    bothSay({ ...START, eurobank: 8500 });
    // 8.614,36 and 76 days on: × 1,0152 = 8.745,298… = 8.745,30.
    expect(debtOnScreen("loan")).toMatchObject({ paid: 1500, remaining: 8745.3 });
  });

  it("taking its card off removes its two records from the screen and leaves what is owed alone", async () => {
    const { action } = await mount(useUpdateRepayment);
    const owed = debtOnScreen("loan")!.remaining;
    await act(() => action().mutateAsync({ ...p1, accountId: null }));
    expect(debtOnScreen("loan")!.remaining).toBe(owed);
    expect(moved(onScreen())).toEqual({ ...START, eurobank: 9500 });
  });

  it("taking its card off deletes its two records on the server too", async () => {
    const { action } = await mount(useUpdateRepayment);
    await act(() => action().mutateAsync({ ...p1, accountId: null }));
    expect(moved(stored("transactions"))).toEqual({ ...START, eurobank: 9500 });
  });

  it("enough to clear the loan: the later one meets no interest, and its interest record goes with it", async () => {
    const { action } = await mount(useUpdateRepayment);
    await act(() => action().mutateAsync({ ...p1, amount: 10060 }));
    await settle();
    // p1: 60 interest, 10.000 off → 0 owed. p2: nothing to charge, all 500 principal.
    expect(["debtint_p1", "debtpay_p1", "debtint_p2", "debtpay_p2"].map(amountOf)).toEqual([60, 10000, undefined, 500]);
    // Eurobank: 10.000 − 10.060 − 500.
    bothSay({ ...START, eurobank: -560 });
    expect(server.writes).toEqual([["update debtPayments/p1", "set transactions/debtpay_p2", "set transactions/debtpay_p1"], ["update debts/loan", "update debtPayments/p1", "delete transactions/debtint_p2"]]);
    expect(cents(onScreen().filter((r) => r.debtId === "loan" && isSpending(r)).reduce((sum, r) => sum + r.amount, 0))).toBe(60);
  });

  it("of one another device deleted: refused, and the later one keeps the interest it now has", async () => {
    const { action } = await mount(useUpdateRepayment);
    // The other device: p1 gone with its money, p2 at 60 days on 10.000 = 120 + 380. Eurobank 10.000 − 500.
    for (const path of [["debtPayments", "p1"], ["transactions", "debtpay_p1"], ["transactions", "debtint_p1"]]) await deleteDoc(doc({}, path[0], path[1]));
    await updateDoc(doc({}, "transactions", "debtint_p2"), { amount: 120 });
    await updateDoc(doc({}, "transactions", "debtpay_p2"), { amount: 380 });
    await act(() => action().mutateAsync({ ...p1, amount: 10060 }).catch(() => {}));
    await settle();
    expect(toasts.error).toHaveBeenCalled();
    expect(["debtint_p2", "debtpay_p2"].map((id) => memoryCollection("transactions")[id]?.amount)).toEqual([120, 380]);
    expect(moved(stored("transactions"))).toEqual({ ...START, eurobank: 9500 });
  });

  it("corrected from a list that lacks the repayment another device made: that one's interest is put right too", async () => {
    const seed = SEED();
    const { p2, ...payments } = seed.debtPayments;
    const { debtpay_p2, debtint_p2, ...transactions } = seed.transactions;
    resetMemoryFirestore({ ...seed, debtPayments: payments, transactions });
    const { action } = await mount(useUpdateRepayment);
    await setDoc(doc({}, "debtPayments", "p2"), p2);
    await setDoc(doc({}, "transactions", "debtpay_p2"), debtpay_p2);
    await setDoc(doc({}, "transactions", "debtint_p2"), debtint_p2);
    await act(() => action().mutateAsync({ ...p1, amount: 1000 }));
    await settle();
    // As with both on the list: 60 + 940, then 9.060 × 0,006 = 54,36 + 445,64. Eurobank 10.000 − 1.000 − 500.
    expect(["debtint_p1", "debtpay_p1", "debtint_p2", "debtpay_p2"].map(amountOf)).toEqual([60, 940, 54.36, 445.64]);
    bothSay({ ...START, eurobank: 8500 });
    expect(debtOnScreen("loan")).toMatchObject({ paid: 1500, remaining: 8745.3 });
  });

  it("with nothing changed writes nothing; refused, puts all of it back", async () => {
    const { action } = await mount(useUpdateRepayment);
    await act(() => action().mutateAsync({ ...p1 }));
    expect(server.writes).toEqual([]);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ ...p1, amount: 1 }).catch(() => {}));
    await settle();
    expect(debtOnScreen("loan")?.paid).toBe(1000);
    bothSay(START);
  });

  it("from the main account to «no money moved» takes its records out", async () => {
    const seed = SEED();
    seed.debtPayments.p1.accountId = "";
    resetMemoryFirestore(seed);
    const { action } = await mount(useUpdateRepayment);
    await act(() => action().mutateAsync({ ...p1, accountId: null }));
    await settle();
    expect([amountOf("debtpay_p1"), amountOf("debtint_p1")]).toEqual([undefined, undefined]);
  });
});

describe("deleting a repayment", () => {
  it("waits for the server, then takes its records along and gives the later one its real interest", async () => {
    const { action } = await mount(useDeleteRepayment);
    const answer = holdServer();
    act(() => action().mutate({ paymentId: "p1", debtId: "loan" }));
    await settle();
    expect(debtOnScreen("loan")?.payments).toHaveLength(2);
    expect(moved(onScreen())).toEqual(START);
    await answer();
    // p2 now meets 60 days on 10.000: 120,00 interest, 380,00 off. The card: 10.000 − 500.
    expect(["debtpay_p1", "debtint_p1", "debtint_p2", "debtpay_p2"].map(amountOf)).toEqual([undefined, undefined, 120, 380]);
    bothSay({ ...START, eurobank: 9500 });
    // 9.620 and 76 days on: × 1,0152 = 9.766,22.
    expect(debtOnScreen("loan")).toMatchObject({ paid: 500, remaining: 9766.22 });
    expect(logged()).toEqual(["debtPayments/p1", "transactions/debtint_p1", "transactions/debtpay_p1"]);
  });

  it("with no interest record never names one: the live rules would refuse the whole batch", async () => {
    const { action } = await mount(() => ({ record: useRecordRepayment(), remove: useDeleteRepayment() }));
    let id = "";
    await act(async () => { id = await action().record.mutateAsync({ debtId: "nikos", amount: 50, date: NOW, accountId: "cash" }); });
    server.writes.length = 0;
    await act(() => action().remove.mutateAsync({ paymentId: id, debtId: "nikos" }));
    expect(server.writes).toEqual([[`delete debtPayments/${id}`, `delete transactions/debtpay_${id}`]]);
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay(START);
  });

  it("refused: still there with its money, and it is said", async () => {
    const { action } = await mount(useDeleteRepayment);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ paymentId: "p1", debtId: "loan" }).catch(() => {}));
    expect(debtOnScreen("loan")?.payments).toHaveLength(2);
    bothSay(START);
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });
});

describe("deleting a debt", () => {
  it("takes its repayments and every record they wrote, and nothing else — pressed twice, once", async () => {
    const { action } = await mount(useDeleteDebt);
    await act(async () => {
      const vars = { debtId: "loan" };
      await Promise.all([action().mutateAsync(vars), action().mutateAsync({ ...vars })]);
    });
    await settle();
    const money = ["debt_loan", "debtint_p1", "debtint_p2", "debtpay_p1", "debtpay_p2"].map((id) => `delete transactions/${id}`);
    expect(server.writes.map((ops) => ops.sort())).toEqual([["delete debtPayments/p1", "delete debtPayments/p2", "delete debts/loan", ...money]]);
    expect(held<DebtWithStatus>(debtKeys.all("u1")).map((d) => d.id)).toEqual(["nikos"]);
    expect(stored("debtPayments")).toEqual([]);
    // Nothing of the loan on Eurobank: no record names it any more.
    bothSay({ cash: -303.5 });
  });

  it("refused: the debt, its repayments and its money all stay", async () => {
    const { action } = await mount(useDeleteDebt);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ debtId: "loan" }).catch(() => {}));
    expect(debtOnScreen("loan")?.payments).toHaveLength(2);
    bothSay(START);
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });

  it("a repayment made on another device, unknown here: it goes too, with its money", async () => {
    const { action } = await mount(useDeleteDebt);
    await setDoc(doc({}, "debtPayments", "p9"), { userId: "u1", debtId: "loan", amount: 40, date: NOW, accountId: "eurobank", ...stamp });
    await setDoc(doc({}, "transactions", "debtpay_p9"), { userId: "u1", type: "expense", amount: 40, date: NOW, debtId: "loan", debtPaymentId: "p9", debtPart: "principal", accountId: "eurobank", categoryId: "debt", description: "x", ...stamp });
    await act(() => action().mutateAsync({ debtId: "loan" }));
    await settle();
    expect(stored("debtPayments")).toEqual([]);
    bothSay({ cash: -303.5 });
  });

  it("deleted elsewhere with its money kept, then here from the old list: the kept money stays", async () => {
    const { action } = await mount(useDeleteDebt);
    await deleteClosedDebts("u1", ["loan"]);
    await act(() => action().mutateAsync({ debtId: "loan" }));
    await settle();
    expect(debtOnScreen("loan")).toBeUndefined();
    expect(moved(stored("transactions"))).toEqual(START);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it("gone while its money stayed: the next visit takes the orphans out", async () => {
    const seed = SEED();
    const { loan: _loan, ...debts } = seed.debts;
    void _loan;
    resetMemoryFirestore({ ...seed, debts, debtPayments: {} });
    expect(moved(stored("transactions"))).toEqual(START);
    renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });
    await waitFor(() => expect(memoryCollection("transactions")).not.toHaveProperty("debt_loan"));
    await settle();
    bothSay({ cash: -303.5 });
  });
});

describe("a debt that paid part of a goal", () => {
  // Nikos paid 550 of the ski trip: the goal's deposit, the expense, and the loan that covers it, on the main account.
  const seedCovered = () => {
    const seed = SEED();
    resetMemoryFirestore({
      ...seed,
      debts: { ...seed.debts, ski: { userId: "u1", person: "Nikos", direction: "owed_by_me", amount: 550, date: day(2026, 12, 20), accountId: "", forGoalId: "g1", coveredExpenseId: "hotel", ...stamp } },
      transactions: {
        ...seed.transactions,
        debt_ski: { userId: "u1", type: "income", amount: 550, date: day(2026, 12, 20), debtId: "ski", debtPart: "loan", categoryId: "debt", description: "Nikos", ...stamp },
        hotel: { userId: "u1", type: "expense", amount: 550, date: day(2026, 12, 20), categoryId: "travel", description: "Ski", ...stamp },
      },
      investmentContributions: { dep: { userId: "u1", goalId: "g1", amount: 550, contributionType: "deposit", date: day(2026, 12, 20), debtId: "ski", coveredBy: "Nikos", ...stamp } },
    });
  };
  const deposits = () => held<InvestmentContribution>(investmentKeys.contributions("u1")).map((c) => c.amount);
  const edit = { debtId: "ski", data: { person: "Nikos", direction: "owed_by_me" as const, amount: 499.9, date: day(2026, 12, 20), accountId: "", forGoalId: "g1" }, covered: { contribution: { id: "dep", set: { amount: 499.9 } }, expense: { id: "hotel", set: { amount: 499.9 } } } };

  it("corrected: the debt, the deposit and the expense in one batch, the main account still at 0", async () => {
    seedCovered();
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    act(() => action().mutate(edit));
    await waitFor(() => expect([deposits()[0], amountOf("hotel"), amountOf("debt_ski"), debtOnScreen("ski")?.remaining]).toEqual([499.9, 499.9, 499.9, 499.9]));
    expect(memoryCollection("investmentContributions").dep.amount).toBe(550);
    await answer();
    expect(server.writes).toEqual([["update debts/ski", "update investmentContributions/dep", "update transactions/hotel", "set transactions/debt_ski"]]);
    expect(memoryCollection("investmentContributions").dep.amount).toBe(499.9);
    // Borrowed 499,90 and spent 499,90: the card never moved.
    bothSay({ ...START, main: 0 });
  });

  it("refused: all four come back to 550", async () => {
    seedCovered();
    const { action } = await mount(useEditDebt);
    server.refuse = () => true;
    await act(() => action().mutateAsync(edit).catch(() => {}));
    await settle();
    expect([deposits()[0], amountOf("hotel"), amountOf("debt_ski"), debtOnScreen("ski")?.remaining]).toEqual([550, 550, 550, 550]);
  });

  it("deleted: the deposit, the expense and the loan's record go in the debt's own batch", async () => {
    seedCovered();
    const { action } = await mount(useDeleteDebt);
    await act(() => action().mutateAsync({ debtId: "ski", covered: { contributionId: "dep", expenseId: "hotel" } }));
    await settle();
    expect(server.writes).toEqual([["delete transactions/debt_ski", "delete investmentContributions/dep", "delete transactions/hotel", "delete debts/ski"]]);
    expect(deposits()).toEqual([]);
    expect(stored("investmentContributions")).toEqual([]);
    bothSay(START);
  });

  it("deleted when its expense is already gone: the missing one is not named, the rest still go", async () => {
    seedCovered();
    const { action } = await mount(useDeleteDebt);
    await deleteDoc(doc({}, "transactions", "hotel"));
    await act(() => action().mutateAsync({ debtId: "ski", covered: { contributionId: "dep", expenseId: "hotel" } }));
    await settle();
    expect(memoryCollection("debts")).not.toHaveProperty("ski");
    expect(memoryCollection("transactions")).not.toHaveProperty("debt_ski");
    expect(toasts.error).not.toHaveBeenCalled();
  });
});

describe("deleting closed debts from «Αρχείο»", () => {
  it("keeps every cent where it was, marked kept — and the next visit does not take it out", async () => {
    const { action } = await mount(useDeleteClosedDebts);
    await act(() => action().mutateAsync(["nikos", "loan"]));
    expect(held(debtKeys.all("u1"))).toEqual([]);
    expect([stored("debts"), stored("debtPayments")]).toEqual([[], []]);
    bothSay(START);
    expect(onScreen().filter((r) => r.debtKept)).toHaveLength(6);
    expect(onScreen().find((r) => r.id === "coffee")).not.toHaveProperty("debtKept");
    server.writes.length = 0;
    renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });
    await settle();
    expect(server.writes).toEqual([]);
    bothSay(START);
  });
});

describe("money kept from a deleted debt", () => {
  it("is never named by another debt's save: the same five documents, to the letter", async () => {
    const { action } = await mount(() => ({ clear: useDeleteClosedDebts(), repay: useRecordRepayment(), create: useCreateDebt() }));
    await act(() => action().clear.mutateAsync(["loan"]));
    const kept = () => stored("transactions").filter((r) => (r as Row).debtKept);
    const before = structuredClone(kept());
    expect(before).toHaveLength(5);
    server.writes.length = 0;
    await act(() => action().repay.mutateAsync({ debtId: "nikos", amount: 300, date: NOW, accountId: "eurobank" }));
    await act(() => action().create.mutateAsync({ person: "Bank", direction: "owed_by_me", amount: 40, date: NOW, accountId: "eurobank" }));
    await settle();
    expect(kept()).toEqual(before);
    expect(server.writes.flat().filter((op) => op.includes("loan") || op.endsWith("_p1") || op.endsWith("_p2"))).toEqual([]);
    // Eurobank 9.000 + 300 + 40.
    bothSay({ ...START, eurobank: 9340 });
  });
});

describe("putting drifted money right on a visit (useHealDebtCash)", () => {
  /** Nikos's record at an old figure, the loan's first interest never written, and a deleted debt's money left behind. */
  const drift = () => {
    const seed = SEED();
    const transactions: Record<string, Record<string, unknown>> = { ...seed.transactions, debt_gone: cash("income", 80, day(2026, 12, 5), "gone", "loan", "cash") };
    transactions.debt_nikos = { ...transactions.debt_nikos, amount: 200 };
    delete transactions.debtint_p1;
    resetMemoryFirestore({ ...seed, transactions });
  };
  const heal = () => renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });

  it("writes only the three that differ, once per visit", async () => {
    drift();
    const view = heal();
    await waitFor(() => expect(server.writes).toHaveLength(2));
    await settle();
    expect(server.writes.flat().sort()).toEqual(["delete transactions/debt_gone", "set transactions/debt_nikos", "set transactions/debtint_p1"]);
    bothSay(START);
    view.rerender();
    await settle();
    expect(server.writes).toHaveLength(2);
  });

  it("waits while anything is being saved, and does nothing offline", async () => {
    drift();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    heal();
    await settle();
    expect(server.writes).toEqual([]);
    online.mockReturnValue(true);
    const { action } = await mount(useUpdateDebt);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", data: { notes: "x" } }));
    await settle();
    heal();
    await settle();
    expect(server.sent).toEqual([["update debts/nikos"]]);
    await answer();
    await waitFor(() => expect(moved(stored("transactions"))).toEqual(START));
  });

  it("never reads a list that has not come as «no debts»: the money stays", async () => {
    const transactions = { data: stored("transactions") as unknown as Transaction[], isSuccess: true, isFetching: false };
    renderHook(() => useHealDebtCash({ data: undefined, isSuccess: false, isFetching: true }, transactions), { wrapper });
    renderHook(() => useHealDebtCash({ data: [], isSuccess: true, isFetching: true }, transactions), { wrapper });
    await settle();
    expect(server.writes).toEqual([]);
  });
});

describe("with the transactions not loaded yet", () => {
  it("a repayment is saved with its money, which names no record the server does not hold", async () => {
    const { result } = renderHook(() => ({ debts: useDebts(), record: useRecordRepayment() }), { wrapper });
    await waitFor(() => expect(result.current.debts.isSuccess).toBe(true));
    await act(async () => { await result.current.record.mutateAsync({ debtId: "nikos", amount: 100, date: NOW, accountId: "cash" }); });
    expect(debtOnScreen("nikos")?.remaining).toBe(200);
    expect(toasts.warning).not.toHaveBeenCalled();
    // Cash: −303,50 + 100.
    expect(moved(stored("transactions"))).toEqual({ ...START, cash: -203.5 });
  });
  it("a repayment is saved; its money, if refused, is said and written by the next visit", async () => {
    server.refuse = (ops) => ops.some((op) => op.includes("transactions/"));
    const { result } = renderHook(() => ({ debts: useDebts(), record: useRecordRepayment() }), { wrapper });
    await waitFor(() => expect(result.current.debts.isSuccess).toBe(true));
    await act(async () => { await result.current.record.mutateAsync({ debtId: "nikos", amount: 100, date: NOW, accountId: "cash" }); });
    expect(debtOnScreen("nikos")?.remaining).toBe(200);
    expect(toasts.warning).toHaveBeenCalledTimes(1);
    server.refuse = undefined;
    renderHook(() => useHealDebtCash(useDebts(), useTransactions()), { wrapper });
    // Cash: −303,50 + 100.
    await waitFor(() => expect(moved(stored("transactions"))).toEqual({ ...START, cash: -203.5 }));
    await settle();
    bothSay({ ...START, cash: -203.5 });
  });
});

describe("one save on top of another", () => {
  it("two repayments before the server answered: both land, once each", async () => {
    const { action } = await mount(useRecordRepayment);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", amount: 50.55, date: NOW, accountId: "cash" }));
    await settle();
    act(() => action().mutate({ debtId: "nikos", amount: 20.2, date: NOW, accountId: "eurobank" }));
    await settle();
    // Cash −303,50 + 50,55; Eurobank 9.000 + 20,20; owed 300 − 70,75.
    const after = { eurobank: 9020.2, cash: -252.95 };
    expect(moved(onScreen())).toEqual(after);
    expect(debtOnScreen("nikos")).toMatchObject({ paid: 70.75, remaining: 229.25 });
    await answer();
    await settle();
    bothSay(after);
    expect(debtOnScreen("nikos")).toMatchObject({ paid: 70.75, remaining: 229.25 });
    expect(server.writes.flat().filter((op) => op.startsWith("set debtPayments/"))).toHaveLength(2);
  });
  it("two repayments, the second refused: only the first is on the debt and the card", async () => {
    const { action } = await mount(useRecordRepayment);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", amount: 50.55, date: NOW, accountId: "cash" }));
    await settle();
    const first = server.sent[0][0];
    server.refuse = (ops) => ops[0] !== first && ops[0].startsWith("set debtPayments/");
    act(() => action().mutate({ debtId: "nikos", amount: 20.2, date: NOW, accountId: "eurobank" }));
    await settle();
    await answer();
    await settle();
    // Cash −303,50 + 50,55; owed 300 − 50,55.
    bothSay({ ...START, cash: -252.95 });
    expect(debtOnScreen("nikos")).toMatchObject({ paid: 50.55, remaining: 249.45 });
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });
  it("moved to another card, then to a third, before the server answered: its money is on the last one alone", async () => {
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    for (const accountId of ["eurobank", "revolut"]) { act(() => action().mutate({ debtId: "nikos", data: { ...lent, accountId } })); await settle(); }
    await answer();
    await settle();
    bothSay({ eurobank: 9000, cash: -3.5, revolut: -300 });
  });
  it("the card taken off when its record is already gone from the server: refused, asked, and saved without naming it", async () => {
    const { action } = await mount(useEditDebt);
    await deleteDoc(doc({}, "transactions", "debt_nikos"));
    server.writes.length = 0;
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...lent, amount: 280, accountId: undefined } }));
    await settle();
    expect(server.writes).toEqual([["update debts/nikos"]]);
    expect([toasts.error, toasts.warning].flatMap((t) => t.mock.calls)).toEqual([]);
    expect(debtOnScreen("nikos")?.remaining).toBe(280);
    bothSay({ eurobank: 9000, cash: -3.5 });
  });
  const lent = { person: "Nikos", direction: "owed_to_me" as const, amount: 300, date: day(2026, 11, 10), accountId: "cash" };
  const noCardSeed = () => {
    const seed = SEED();
    delete (seed.debts.nikos as { accountId?: string }).accountId;
    delete (seed.transactions as { debt_nikos?: unknown }).debt_nikos;
    return seed;
  };

  it("card put on, then taken off again before the server answered", async () => {
    resetMemoryFirestore(noCardSeed());
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", data: lent }));
    await settle();
    act(() => action().mutate({ debtId: "nikos", data: { ...lent, accountId: undefined } }));
    await settle();
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });
  it("a new debt with a card, corrected to no card before the server answered", async () => {
    const { action } = await mount(() => ({ create: useCreateDebt(), edit: useEditDebt() }));
    const answer = holdServer();
    const maria: CreateDebtDTO = { person: "Maria", direction: "owed_by_me", amount: 250.1, date: day(2026, 12, 31), accountId: "cash" };
    act(() => action().create.mutate(maria));
    await settle();
    const id = held<DebtWithStatus>(debtKeys.all("u1")).find((d) => d.person === "Maria")!.id;
    act(() => action().edit.mutate({ debtId: id, data: { ...maria, accountId: undefined } }));
    await settle();
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay(START);
  });
  it("a new repayment of the loan with a card, corrected to no card before the server answered", async () => {
    const { action } = await mount(() => ({ rec: useRecordRepayment(), edit: useUpdateRepayment() }));
    const answer = holdServer();
    act(() => action().rec.mutate({ debtId: "loan", amount: 500, date: day(2026, 11, 30), accountId: "eurobank" }));
    await settle();
    const p = debtOnScreen("loan")!.payments.find((x) => x.id !== "p1" && x.id !== "p2")!;
    act(() => action().edit.mutate({ paymentId: p.id, debtId: "loan", amount: 500, date: day(2026, 11, 30), accountId: null }));
    await settle();
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay(START);
  });
  it("off, on, off quickly", async () => {
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    for (const accountId of [undefined, "cash", undefined]) { act(() => action().mutate({ debtId: "nikos", data: { ...lent, accountId } })); await settle(); }
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });
  it("money write refused, then another save", async () => {
    const { action } = await mount(useEditDebt);
    server.refuse = (ops) => ops.some((o) => o.includes("transactions/"));
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...lent, accountId: undefined } }).catch(() => {}));
    await settle();
    server.refuse = undefined;
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...lent, accountId: undefined, amount: 250 } }));
    await settle();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });
  it("correction to no card, then the debt deleted at once", async () => {
    const { action } = await mount(() => ({ edit: useEditDebt(), del: useDeleteDebt() }));
    const answer = holdServer();
    act(() => action().edit.mutate({ debtId: "nikos", data: { ...lent, accountId: undefined } }));
    await settle();
    act(() => action().del.mutate({ debtId: "nikos" }));
    await settle();
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });
  it("repayment card off, then that repayment deleted at once", async () => {
    const { action } = await mount(() => ({ edit: useUpdateRepayment(), del: useDeleteRepayment() }));
    const answer = holdServer();
    act(() => action().edit.mutate({ paymentId: "p2", debtId: "loan", amount: 500, date: day(2026, 10, 31), accountId: null }));
    await settle();
    act(() => action().del.mutate({ paymentId: "p2", debtId: "loan" }));
    await settle();
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay({ ...START, eurobank: 9500 });
  });
  it("interest off then on again, in flight and one after another", async () => {
    const { action } = await mount(useEditDebt);
    const off = { person: "Bank", direction: "owed_by_me" as const, amount: 10000, date: day(2026, 9, 1), accountId: "eurobank" };
    const on = { ...off, interestRate: 7.3, termMonths: 60 };
    await act(() => action().mutateAsync({ debtId: "loan", data: off })); await settle();
    bothSay(START); expect(stored("transactions").some((r) => r.id.startsWith("debtint"))).toBe(false);
    await act(() => action().mutateAsync({ debtId: "loan", data: on })); await settle();
    bothSay(START); expect(facts(stored("transactions"))).toEqual(facts(Object.entries(SEED().transactions).map(([id, d]) => ({ id, ...d }))));
    const answer = holdServer();
    act(() => action().mutate({ debtId: "loan", data: off })); await settle();
    act(() => action().mutate({ debtId: "loan", data: on })); await settle();
    await answer();
    await settle();
    bothSay(START); expect(facts(stored("transactions"))).toEqual(facts(Object.entries(SEED().transactions).map(([id, d]) => ({ id, ...d }))));
    expect(toasts.warning).not.toHaveBeenCalled();
  });
  it("transactions list not loaded", async () => {
    const { action } = await mount(useEditDebt);
    client.removeQueries({ queryKey: transactionKeys.all("u1") });
    await act(() => action().mutateAsync({ debtId: "nikos", data: { ...lent, accountId: undefined } })); await settle();
    expect(moved(stored("transactions"))).toEqual({ eurobank: 9000, cash: -3.5 });
  });
  it("transactions refetched between preview and write", async () => {
    const { action } = await mount(useEditDebt);
    const answer = holdServer();
    act(() => action().mutate({ debtId: "nikos", data: { ...lent, accountId: undefined } })); await settle();
    await act(() => client.refetchQueries({ queryKey: transactionKeys.all("u1") }));
    await answer();
    await settle();
    expect(toasts.warning).not.toHaveBeenCalled();
    bothSay({ eurobank: 9000, cash: -3.5 });
  });
});
