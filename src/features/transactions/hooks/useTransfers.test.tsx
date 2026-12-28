import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enterDemo, exitDemo } from "../../../demo/demoMode";
import { memoryCollection, resetMemoryFirestore } from "../../../demo/memoryFirestore";
import { expectedByAccount, readCheckIns, type MoneyAccount } from "../../accounts/accountsUtils";
import { isEarning, isSpending } from "../../../shared/utils/moneyModel";
import { firestoreToDate, toISODay } from "../../../shared/utils/dates";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { transferOf, transferRecords, type TransferInput } from "../transfers";
import { transactionKeys, useTransactions } from "./useTransactions";
import { useDeleteTransfer, useSaveTransfer } from "./useTransfers";

// A transfer is two halves or none: written, corrected and deleted together, every account's balance worked out by hand and the
// total never moving. The hooks run over the real data layer and an in-memory server that refuses, as the live rules do, a batch
// that names a missing document.

const server = vi.hoisted(() => ({
  /** Every write that reached the server, as the documents it named; the user document's log aside. */
  writes: [] as string[][],
  /** While set, the server has not answered yet. */
  gate: undefined as Promise<void> | undefined,
  refuse: undefined as ((ops: string[]) => boolean) | undefined,
}));

vi.mock("../../../demo/memoryFirestore", async (original) => {
  const real = await original<typeof import("../../../demo/memoryFirestore")>();
  const denied = () => Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
  const send = async (all: string[], go: () => Promise<void>) => {
    // The deletion log travels in the same batch; its own tests are in `firebase/syncFaults.test.ts`.
    const ops = all.filter((op) => !op.includes(" users/"));
    if (ops.length === 0) return go();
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
vi.mock("../../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const NOW = new Date(2027, 0, 5, 12);
const FIRST = new Date(2026, 11, 31, 9, 30);

/** 200 out of Eurobank as cash, on the last day of the year. */
const atm: TransferInput = { id: "x1", from: "eurobank", to: "cash", amount: 200, date: day(2026, 12, 31), label: "Eurobank → Cash", note: "ATM" };
const [atmOut, atmIn] = transferRecords(atm);
const row = (record: Partial<Transaction>, at: Date) => {
  const { id: _id, ...rest } = record;
  void _id;
  return { ...rest, userId: "u1", createdAt: at, updatedAt: at };
};
const SEED = () => ({
  users: { u1: { id: "u1", currency: "EUR" } },
  transactions: {
    pay: row({ type: "income", amount: 1000, date: day(2026, 12, 30), accountId: "eurobank", categoryId: "pay", description: "Pay" }, FIRST),
    coffee: row({ type: "expense", amount: 3.5, date: day(2027, 1, 2), accountId: "cash", categoryId: "food", description: "Coffee" }, FIRST),
    [atmOut.id]: row(atmOut, FIRST),
    [atmIn.id]: row(atmIn, FIRST),
  },
});
// By hand: Eurobank 1.000 − 200; cash 200 − 3,50; together 996,50 = 1.000 − 3,50.
const START = { eurobank: 800, cash: 196.5 };

const CARDS: MoneyAccount[] = [
  { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
  { id: "cash", name: "Cash", kind: "cash" },
];

const cents = (n: number) => Math.round(n * 100) / 100;
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const onScreen = () => client.getQueryData<Transaction[]>(transactionKeys.all("u1")) ?? [];
const onServer = () => Object.entries(memoryCollection("transactions")).map(([id, data]) => ({ id, ...data }) as unknown as Transaction);
const facts = (rows: Transaction[]) => rows.map((r) => `${r.id} ${r.type} ${r.amount} ${r.accountId} ${toISODay(firestoreToDate(r.date))} ${r.transferPart ?? "-"} ${r.notes ?? "-"}`).sort();
const moved = (rows: Transaction[]) => {
  const by: Record<string, number> = {};
  for (const r of rows) by[r.accountId ?? "main"] = cents((by[r.accountId ?? "main"] ?? 0) + (r.type === "income" ? r.amount : -r.amount));
  return by;
};
/** The screen and the server hold the same records, each account at this sum — and all of them together at 996,50. */
const bothSay = (balances: Record<string, number>) => {
  expect(moved(onScreen())).toEqual(balances);
  expect(facts(onScreen())).toEqual(facts(onServer()));
  expect(cents(Object.values(balances).reduce((s, n) => s + n, 0))).toBe(996.5);
};
/** Income and spending of everything on screen: the pay and the coffee, whatever moved between accounts. */
const earnedAndSpent = () => [onScreen().filter(isEarning), onScreen().filter(isSpending)].map((rows) => rows.reduce((s, r) => s + r.amount, 0));

const holdServer = () => {
  let answer!: () => void;
  server.gate = new Promise((resolve) => (answer = resolve));
  return () => act(async () => { answer(); server.gate = undefined; await new Promise((r) => setTimeout(r, 30)); });
};
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

async function mount<T>(hook: () => T) {
  const view = renderHook(() => ({ list: useTransactions(), action: hook() }), { wrapper });
  await waitFor(() => expect(view.result.current.list.isSuccess).toBe(true));
  return () => view.result.current.action;
}

beforeAll(() => enterDemo());
afterAll(() => exitDemo());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetMemoryFirestore(SEED());
  Object.assign(server, { writes: [], gate: undefined, refuse: undefined });
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a new transfer", () => {
  const input: TransferInput = { id: "x2", from: "cash", to: "revolut", amount: 50.255, date: day(2027, 1, 4), label: "Cash → Revolut" };

  it("shows both halves at once and stores them in one batch: out of one, into the other, to the cent", async () => {
    const action = await mount(useSaveTransfer);
    const answer = holdServer();
    act(() => action().mutate({ records: transferRecords(input) }));
    // 50,255 is written 50,26: cash 196,50 − 50,26 = 146,24.
    const after = { eurobank: 800, cash: 146.24, revolut: 50.26 };
    await waitFor(() => expect(moved(onScreen())).toEqual(after));
    expect(moved(onServer())).toEqual(START);
    await answer();
    expect(server.writes).toEqual([["set transactions/xfer_x2_out", "set transactions/xfer_x2_in"]]);
    bothSay(after);
    expect(earnedAndSpent()).toEqual([1000, 3.5]);
  });

  it("refused: neither half stays, and no account moved", async () => {
    const action = await mount(useSaveTransfer);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ records: transferRecords(input) }).catch(() => {}));
    await settle();
    expect(transferOf(onScreen(), "x2")).toEqual({ out: undefined, in: undefined });
    bothSay(START);
  });

  it("dated after today is refused before anything is written, and leaves the screen", async () => {
    const action = await mount(useSaveTransfer);
    await act(async () => { await expect(action().mutateAsync({ records: transferRecords({ ...input, date: day(2027, 1, 20) }) })).rejects.toThrow(); });
    await settle();
    expect(server.writes).toEqual([]);
    bothSay(START);
  });
});

describe("correcting a transfer", () => {
  const correct = (over: Partial<TransferInput>) => ({ records: transferRecords({ ...atm, ...over }), createdAt: FIRST, storedDate: atm.date });

  it("moves both halves — amount, day and the account it went to — over the old pair", async () => {
    const action = await mount(useSaveTransfer);
    await act(() => action().mutateAsync(correct({ to: "revolut", amount: 120.4, date: day(2027, 1, 1) })));
    // Eurobank 1.000 − 120,40; cash only the coffee; Revolut the 120,40.
    bothSay({ eurobank: 879.6, cash: -3.5, revolut: 120.4 });
    expect(onScreen()).toHaveLength(4);
    const { out, in: into } = transferOf(onScreen(), "x1");
    expect([out?.amount, into?.amount]).toEqual([120.4, 120.4]);
    expect([out, into].map((half) => toISODay(firestoreToDate(half!.date)))).toEqual(["2027-01-01", "2027-01-01"]);
    // Still written when it was first written.
    expect([out?.createdAt, memoryCollection("transactions").xfer_x1_in.createdAt]).toEqual([FIRST, FIRST]);
    expect(earnedAndSpent()).toEqual([1000, 3.5]);
  });

  it("one the bank reading of its own day already holds: corrected, the cards still show what was read", async () => {
    const read = readCheckIns([{ id: "c", at: new Date(2026, 11, 31, 18).toISOString(), amounts: { eurobank: 800, cash: 200 } }], CARDS, [])[0];
    const cards = (rows: Transaction[]) => expectedByAccount(CARDS, read, rows);
    const marked = transferRecords({ ...atm, inReading: true });
    resetMemoryFirestore({ ...SEED(), transactions: { ...SEED().transactions, ...Object.fromEntries(marked.map((half) => [half.id, row(half, new Date(2026, 11, 31, 18, 5))])) } });
    const action = await mount(useSaveTransfer);
    // Since the reading, only the pay of the day before it and the coffee after: 200 − 3,50.
    const before = { eurobank: 800, cash: 196.5 };
    expect(cards(onScreen())).toEqual(before);
    await act(() => action().mutateAsync({ ...correct({ amount: 250, inReading: true }), createdAt: new Date(2026, 11, 31, 18, 5) }));
    expect([cards(onScreen()), cards(onServer())]).toEqual([before, before]);
    // Without its mark it would leave both cards a second time.
    const unmarked = onServer().map((r) => (r.transferId ? { ...r, inReading: undefined } : r));
    expect(cards(unmarked)).toEqual({ eurobank: 550, cash: 446.5 });
  });

  it("turned the other way round, each account gains what it had lost", async () => {
    const action = await mount(useSaveTransfer);
    await act(() => action().mutateAsync(correct({ from: "cash", to: "eurobank" })));
    bothSay({ eurobank: 1200, cash: -203.5 });
  });

  it("refused: the old pair comes back whole", async () => {
    const action = await mount(useSaveTransfer);
    server.refuse = () => true;
    await act(() => action().mutateAsync(correct({ amount: 1 })).catch(() => {}));
    await settle();
    bothSay(START);
  });

  it("with nothing changed writes nothing — but one half that differs is enough to write both", async () => {
    const action = await mount(useSaveTransfer);
    await act(() => action().mutateAsync(correct({})));
    expect(server.writes).toEqual([]);
    client.setQueryData<Transaction[]>(transactionKeys.all("u1"), (rows) => rows?.map((r) => (r.id === "xfer_x1_in" ? { ...r, amount: 199 } : r)));
    await act(() => action().mutateAsync(correct({})));
    expect(server.writes).toHaveLength(1);
    bothSay(START);
  });

  it("a note rewritten is on both halves", async () => {
    const action = await mount(useSaveTransfer);
    await act(() => action().mutateAsync(correct({ note: "Holiday" })));
    expect(onServer().filter((r) => r.transferId).map((r) => r.notes)).toEqual(["Holiday", "Holiday"]);
    bothSay(START);
  });

  it("a note cleared goes from both halves", async () => {
    const action = await mount(useSaveTransfer);
    await act(() => action().mutateAsync(correct({ note: undefined })));
    expect(onServer().filter((r) => r.transferId).map((r) => r.notes)).toEqual([undefined, undefined]);
  });
});

describe("deleting a transfer", () => {
  it("takes both halves at once, pressed twice or not, and tells the other devices of both", async () => {
    const action = await mount(useDeleteTransfer);
    const answer = holdServer();
    act(() => { action().mutate("x1"); action().mutate("x1"); });
    // As if never made: Eurobank 1.000, cash −3,50.
    const after = { eurobank: 1000, cash: -3.5 };
    await waitFor(() => expect(moved(onScreen())).toEqual(after));
    expect(moved(onServer())).toEqual(START);
    await answer();
    expect(server.writes).toEqual([["delete transactions/xfer_x1_out", "delete transactions/xfer_x1_in"]]);
    bothSay(after);
    expect(Object.keys(memoryCollection("users").u1.syncDeletes as object).sort()).toEqual(["transactions__xfer_x1_in", "transactions__xfer_x1_out"]);
  });

  it("refused: both halves come back, never one", async () => {
    const action = await mount(useDeleteTransfer);
    server.refuse = () => true;
    await act(() => action().mutateAsync("x1").catch(() => {}));
    await settle();
    bothSay(START);
  });

  it("offline nothing is sent and both halves come back", async () => {
    const action = await mount(useDeleteTransfer);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => { await expect(action().mutateAsync("x1")).rejects.toThrow(/connection/); });
    vi.restoreAllMocks();
    await settle();
    expect(server.writes).toEqual([]);
    bothSay(START);
  });
});
