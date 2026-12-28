import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enterDemo, exitDemo } from "../../demo/demoMode";
import { memoryCollection, resetMemoryFirestore } from "../../demo/memoryFirestore";
import { resetWorkspaceDeviceCache } from "../../shared/hooks/useWorkspaceSetting";
import { BUSINESS_CATEGORY_ID } from "../../shared/utils/categories";
import { firestoreToDate, toISODay } from "../../shared/utils/dates";
import { transactionKeys, useTransactions } from "../transactions/hooks/useTransactions";
import type { BusinessEntry, BusinessEntryInput, Transaction } from "../../shared/types/IndexTypes";
import { monthSummary, personalRecord } from "./businessSummary";
import { businessKeys, newBusinessId, newLineId, useBusinesses, useBusinessEntries, useDeleteBusiness, useDeleteClosing, useSaveClosing, type ClosingSave } from "./useBusiness";

// A day's closing and its profit in the owner's own money are one thing: saved, corrected and deleted together. The hooks run
// over the real data layer and an in-memory server that refuses, as the live rules do, a batch naming a missing document.
// Every profit is worked out by hand, and a month is read twice: from its closings and from the personal records they wrote.

const server = vi.hoisted(() => ({
  /** Every write that reached the server, as the documents it named; the user document's log aside. */
  writes: [] as string[][],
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
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

const NOW = new Date(2027, 0, 3, 12);
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const DECEMBER = day(2026, 12, 1);
const stamp = { createdAt: day(2026, 12, 1), updatedAt: day(2026, 12, 1) };
const closingOf = (businessId: string, date: Date, incomes: number[], expenses: number[], accountId?: string): BusinessEntryInput => ({
  businessId, date, incomes: incomes.map((amount, i) => ({ lineId: `in${i}`, amount })), expenses: expenses.map((amount, i) => ({ lineId: `out${i}`, amount })), ...(accountId ? { accountId } : {}),
});
const personal = (closing: BusinessEntryInput) => personalRecord(closing, (type) => (type === "income" ? "Profit" : "Loss"));
const entry = (closing: BusinessEntryInput, linkedTransactionId?: string) => ({ ...closing, userId: "u1", lineIds: ["in0", "out0"], ...(linkedTransactionId ? { linkedTransactionId } : {}), ...stamp });
const record = (type: "income" | "expense", amount: number, date: Date, businessId: string, businessEntryId: string, accountId: string) => ({ userId: "u1", type, amount, date, businessId, businessEntryId, accountId, categoryId: BUSINESS_CATEGORY_ID, description: type === "income" ? "Profit" : "Loss", ...stamp });

// The pharmacy: 512,30 + 88,25 = 600,55 in, 140,10 + 12,35 = 152,45 out → 448,10 on 30 Nov;
//   100,10 − 250,30 = −150,20 on 31 Dec; 50 − 50 = 0 on 2 Dec, so no record.
// The stall: 80 − 30,50 = 49,50 on 1 Dec. And a coffee of the owner's own.
const NOV30 = closingOf("pharmacy", day(2026, 11, 30), [512.3, 88.25], [140.1, 12.35], "eurobank");
const DEC31 = closingOf("pharmacy", day(2026, 12, 31), [100.1], [250.3], "cash");
const DEC2 = closingOf("pharmacy", day(2026, 12, 2), [50], [50]);
const STALL = closingOf("stall", day(2026, 12, 1), [80], [30.5], "cash");
const LINES = [{ id: "in0", name: "Till" }];
const SEED = () => ({
  users: { u1: { id: "u1", currency: "EUR", workspace: { "business-on": true, businesses: [{ id: "pharmacy", name: "Pharmacy", incomeLines: LINES, expenseLines: [] }, { id: "stall", name: "Stall", incomeLines: LINES, expenseLines: [] }] } } },
  businessEntries: { nov30: entry(NOV30, "t-nov30"), dec31: entry(DEC31, "t-dec31"), dec2: entry(DEC2), stall: entry(STALL, "t-stall") } as Record<string, Record<string, unknown>>,
  transactions: {
    "t-nov30": record("income", 448.1, day(2026, 11, 30), "pharmacy", "nov30", "eurobank"),
    "t-dec31": record("expense", 150.2, day(2026, 12, 31), "pharmacy", "dec31", "cash"),
    "t-stall": record("income", 49.5, day(2026, 12, 1), "stall", "stall", "cash"),
    coffee: { userId: "u1", type: "expense", amount: 3.5, date: day(2026, 12, 5), accountId: "cash", categoryId: "food", description: "Coffee", ...stamp },
  } as Record<string, Record<string, unknown>>,
});
// By hand: Eurobank 448,10; cash −150,20 + 49,50 − 3,50 = −104,20.
const START = { eurobank: 448.1, cash: -104.2 };

const cents = (n: number) => Math.round(n * 100) / 100;
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const entries = () => client.getQueryData<BusinessEntry[]>(businessKeys.all("u1")) ?? [];
const onScreen = () => client.getQueryData<Transaction[]>(transactionKeys.all("u1")) ?? [];
const stored = <T,>(col: string) => Object.entries(memoryCollection(col)).map(([id, data]) => ({ id, ...data }) as unknown as T);
const facts = (rows: Transaction[]) => rows.map((r) => `${r.id} ${r.type} ${r.amount} ${r.accountId ?? "-"} ${toISODay(firestoreToDate(r.date))} ${r.businessEntryId ?? "-"} ${r.categoryId} ${r.description}`).sort();
const closings = (rows: BusinessEntry[]) => rows.map((r) => `${r.id} ${r.businessId} ${toISODay(firestoreToDate(r.date))} ${JSON.stringify([r.incomes, r.expenses, r.lineIds?.length, r.linkedTransactionId ?? null, r.notes ?? null])}`).sort();
const moved = (rows: Transaction[]) => {
  const by: Record<string, number> = {};
  for (const r of rows) by[r.accountId ?? "main"] = cents((by[r.accountId ?? "main"] ?? 0) + (r.type === "income" ? r.amount : -r.amount));
  return by;
};
/** Both lists the same on screen and server, each account at this sum, and every link leading both ways. */
const bothSay = (balances: Record<string, number>) => {
  expect(moved(onScreen())).toEqual(balances);
  expect(facts(onScreen())).toEqual(facts(stored("transactions")));
  // The seed's own `lineIds` are short; what is compared is that both hold the same.
  expect(closings(entries())).toEqual(closings(stored("businessEntries")));
  const links = entries().flatMap((e) => (e.linkedTransactionId ? [`${e.id}>${e.linkedTransactionId}`] : [])).sort();
  expect(onScreen().flatMap((r) => (r.businessEntryId ? [`${r.businessEntryId}>${r.id}`] : [])).sort()).toEqual(links);
};
/** A month's profit the two ways: summed from its closings, and from the records in the owner's own money. */
const monthTwice = (month: Date, profit: number) => {
  expect(monthSummary(entries(), month).profit).toBe(profit);
  const own = onScreen().filter((r) => r.businessEntryId && toISODay(firestoreToDate(r.date)).slice(0, 7) === toISODay(month).slice(0, 7));
  expect(cents(own.reduce((s, r) => s + (r.type === "income" ? r.amount : -r.amount), 0))).toBe(profit);
};
const save = (closing: BusinessEntryInput, editing?: ClosingSave["editing"]): ClosingSave => ({ closing, personal: personal(closing), ...(editing ? { editing } : {}) });

const holdServer = () => {
  let answer!: () => void;
  server.gate = new Promise((resolve) => (answer = resolve));
  return () => act(async () => { answer(); server.gate = undefined; await new Promise((r) => setTimeout(r, 30)); });
};
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

async function mount<T>(hook: () => T) {
  const view = renderHook(() => ({ entries: useBusinessEntries(), list: useTransactions(), businesses: useBusinesses()[0], action: hook() }), { wrapper });
  await waitFor(() => expect(view.result.current.entries.isSuccess && view.result.current.list.isSuccess).toBe(true));
  return { action: () => view.result.current.action, names: () => view.result.current.businesses.map((b) => b.id) };
}

beforeAll(() => enterDemo());
afterAll(() => exitDemo());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetWorkspaceDeviceCache();
  resetMemoryFirestore(SEED());
  Object.assign(server, { writes: [], gate: undefined, refuse: undefined });
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("reading the closings", () => {
  it("both months add up either way: November 448,10, December −150,20 + 0 + 49,50 = −100,70", async () => {
    await mount(useSaveClosing);
    bothSay(START);
    monthTwice(day(2026, 11, 1), 448.1);
    monthTwice(DECEMBER, -100.7);
  });

  it("are not read at all while the page is switched off", async () => {
    const seed = SEED();
    seed.users.u1.workspace["business-on"] = false;
    resetMemoryFirestore(seed);
    const { result } = renderHook(() => ({ entries: useBusinessEntries(), list: useTransactions() }), { wrapper });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    await settle();
    expect(result.current.entries.fetchStatus).toBe("idle");
    expect(client.getQueryData(businessKeys.all("u1"))).toBeUndefined();
  });

  it("gives every business and line made here an id of its own", () => {
    const ids = Array.from({ length: 200 }, () => [newBusinessId(), newLineId()]).flat();
    expect(new Set(ids).size).toBe(400);
  });
});

describe("a new closing", () => {
  it("a profit is on screen with its income before the server answers, and stored in one batch", async () => {
    const { action } = await mount(useSaveClosing);
    const answer = holdServer();
    // 0,10 + 0,20 in, 0,05 out: 0,25 — not 0,25000000000000006.
    act(() => action().mutate(save(closingOf("pharmacy", day(2027, 1, 2), [0.1, 0.2], [0.05], "eurobank"))));
    const after = { eurobank: 448.35, cash: -104.2 };
    await waitFor(() => expect(moved(onScreen())).toEqual(after));
    expect(entries()).toHaveLength(5);
    expect(stored("businessEntries")).toHaveLength(4);
    await answer();
    const id = entries().find((e) => toISODay(firestoreToDate(e.date)) === "2027-01-02")!;
    expect(server.writes).toEqual([[`set businessEntries/${id.id}`, `set transactions/${id.linkedTransactionId}`]]);
    bothSay(after);
    monthTwice(day(2027, 1, 1), 0.25);
    monthTwice(DECEMBER, -100.7);
    expect(onScreen().find((r) => r.id === id.linkedTransactionId)?.categoryId).toBe(BUSINESS_CATEGORY_ID);
  });

  it("a loss is an expense of the same size", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save(closingOf("stall", day(2026, 12, 31), [10], [30.4], "cash"))));
    // −104,20 − 20,40.
    bothSay({ eurobank: 448.1, cash: -124.6 });
    monthTwice(DECEMBER, -121.1);
  });

  it("a day that came to nothing writes the closing alone", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save(closingOf("stall", day(2027, 1, 2), [30.4], [30.4], "cash"))));
    expect(entries()).toHaveLength(5);
    expect(server.writes.map((w) => w.length)).toEqual([1]);
    bothSay(START);
  });

  it("refused: neither the closing nor its money stays", async () => {
    const { action } = await mount(useSaveClosing);
    server.refuse = () => true;
    await act(() => action().mutateAsync(save(closingOf("stall", day(2027, 1, 2), [100], []))).catch(() => {}));
    await settle();
    expect(entries()).toHaveLength(4);
    bothSay(START);
  });
});

describe("correcting a closing", () => {
  const editing = (id: string, previousTransactionId?: string) => ({ id, previousTransactionId, createdAt: stamp.createdAt, storedDate: NOV30.date });

  it("a profit that was really a loss: the same record turns into an expense", async () => {
    const { action } = await mount(useSaveClosing);
    const answer = holdServer();
    // 600,55 in, 700,60 out: −100,05 where 448,10 was.
    const closing = closingOf("pharmacy", NOV30.date, [512.3, 88.25], [700.6], "eurobank");
    act(() => action().mutate(save(closing, editing("nov30", "t-nov30"))));
    await waitFor(() => expect(moved(onScreen())).toEqual({ eurobank: -100.05, cash: -104.2 }));
    await answer();
    expect(server.writes).toEqual([["update businessEntries/nov30", "update transactions/t-nov30"]]);
    bothSay({ eurobank: -100.05, cash: -104.2 });
    expect(entries()).toHaveLength(4);
    monthTwice(day(2026, 11, 1), -100.05);
  });

  it("to nothing: its record is deleted, the closing stays without a link", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save(closingOf("pharmacy", NOV30.date, [20], [20], "eurobank"), editing("nov30", "t-nov30"))));
    expect(server.writes).toEqual([["update businessEntries/nov30", "delete transactions/t-nov30"]]);
    expect(memoryCollection("businessEntries").nov30).not.toHaveProperty("linkedTransactionId");
    expect(Object.keys(memoryCollection("users").u1.syncDeletes as object)).toEqual(["transactions__t-nov30"]);
    bothSay({ cash: -104.2 });
    monthTwice(day(2026, 11, 1), 0);
  });

  it("from nothing to a profit: it gets a record, linked both ways", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save(closingOf("pharmacy", DEC2.date, [50], [19.99], "cash"), { ...editing("dec2"), storedDate: DEC2.date })));
    // −104,20 + 30,01.
    bothSay({ eurobank: 448.1, cash: -74.19 });
    monthTwice(DECEMBER, -70.69);
  });

  it("moved to another month and another business, both months follow", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save({ ...NOV30, businessId: "stall", date: day(2026, 12, 3) }, editing("nov30", "t-nov30"))));
    bothSay(START);
    monthTwice(day(2026, 11, 1), 0);
    monthTwice(DECEMBER, 347.4); // −100,70 + 448,10
    expect(onScreen().find((r) => r.id === "t-nov30")?.businessId).toBe("stall");
  });

  it("onto another card: the first gives the profit back, the second takes it", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save({ ...NOV30, accountId: "cash" }, editing("nov30", "t-nov30"))));
    expect(server.writes).toEqual([["update businessEntries/nov30", "update transactions/t-nov30"]]);
    // Cash: −104,20 + 448,10; Eurobank holds nothing of it.
    bothSay({ cash: 343.9 });
    monthTwice(day(2026, 11, 1), 448.1);
  });

  it("with its card taken off: neither the closing nor its record names one any more", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save({ ...NOV30, accountId: undefined }, editing("nov30", "t-nov30"))));
    expect(memoryCollection("businessEntries").nov30).not.toHaveProperty("accountId");
    expect(memoryCollection("transactions")["t-nov30"]).not.toHaveProperty("accountId");
    bothSay({ main: 448.1, cash: -104.2 });
  });

  it("from the year's last day to the next one's first: the loss changes year with it", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save({ ...DEC31, date: day(2027, 1, 1) }, { ...editing("dec31", "t-dec31"), storedDate: DEC31.date })));
    bothSay(START);
    monthTwice(DECEMBER, 49.5); // −100,70 + 150,20
    monthTwice(day(2027, 1, 1), -150.2);
  });

  it("whose record was deleted on another device writes it again under its id", async () => {
    const { action } = await mount(useSaveClosing);
    const { deleteDoc, doc } = await import("../../demo/memoryFirestore");
    await deleteDoc(doc({}, "transactions", "t-nov30"));
    server.writes.length = 0;
    await act(() => action().mutateAsync(save(closingOf("pharmacy", NOV30.date, [10], [], "eurobank"), editing("nov30", "t-nov30"))));
    expect(server.writes).toEqual([["update businessEntries/nov30", "set transactions/t-nov30"]]);
    bothSay({ eurobank: 10, cash: -104.2 });
  });

  it("with nothing changed writes nothing; refused, puts both lists back", async () => {
    const { action } = await mount(useSaveClosing);
    await act(() => action().mutateAsync(save(NOV30, editing("nov30", "t-nov30"))));
    expect(server.writes).toEqual([]);
    server.refuse = () => true;
    await act(() => action().mutateAsync(save(closingOf("pharmacy", NOV30.date, [1], [], "eurobank"), editing("nov30", "t-nov30"))).catch(() => {}));
    await settle();
    bothSay(START);
    monthTwice(day(2026, 11, 1), 448.1);
  });
});

describe("deleting a closing", () => {
  it("waits for the server, then takes its record along — pressed twice, once", async () => {
    const { action } = await mount(useDeleteClosing);
    const answer = holdServer();
    const pressed = { id: "dec31", linkedTransactionId: "t-dec31" };
    act(() => { action().mutate(pressed); action().mutate({ ...pressed }); });
    await settle();
    expect(entries()).toHaveLength(4);
    await answer();
    expect(server.writes).toEqual([["delete businessEntries/dec31", "delete transactions/t-dec31"]]);
    // The loss is undone: −104,20 + 150,20.
    bothSay({ eurobank: 448.1, cash: 46 });
    monthTwice(DECEMBER, 49.5);
  });

  it("with no record, or one already gone, names only what is there", async () => {
    const { action } = await mount(useDeleteClosing);
    await act(() => action().mutateAsync({ id: "dec2" }));
    const { deleteDoc, doc } = await import("../../demo/memoryFirestore");
    await deleteDoc(doc({}, "transactions", "t-stall"));
    server.writes.length = 0;
    await act(() => action().mutateAsync({ id: "stall", linkedTransactionId: "t-stall" }));
    expect(server.writes).toEqual([["delete businessEntries/stall"]]);
    bothSay({ eurobank: 448.1, cash: -153.7 });
  });

  it("one of two of the same business on the same day: the other keeps its own record", async () => {
    const { action } = await mount(() => ({ add: useSaveClosing(), remove: useDeleteClosing() }));
    // 40,40 − 10,15 = 30,25 beside the day's loss of 150,20.
    await act(() => action().add.mutateAsync(save(closingOf("pharmacy", DEC31.date, [40.4], [10.15], "cash"))));
    bothSay({ eurobank: 448.1, cash: -73.95 });
    monthTwice(DECEMBER, -70.45);
    await act(() => action().remove.mutateAsync({ id: "dec31", linkedTransactionId: "t-dec31" }));
    // −73,95 + 150,20.
    bothSay({ eurobank: 448.1, cash: 76.25 });
    monthTwice(DECEMBER, 79.75);
  });

  it("refused: the closing and its money both stay", async () => {
    const { action } = await mount(useDeleteClosing);
    server.refuse = () => true;
    await act(() => action().mutateAsync({ id: "dec31", linkedTransactionId: "t-dec31" }).catch(() => {}));
    bothSay(START);
  });
});

describe("deleting a business", () => {
  const storedNames = () => ((memoryCollection("users").u1.workspace as { businesses: { id: string }[] }).businesses ?? []).map((b) => b.id);

  it("takes its closings and their records, then the business; the other one and the coffee stay", async () => {
    const { action, names } = await mount(useDeleteBusiness);
    await act(() => action().mutateAsync("pharmacy"));
    expect(server.writes.flat().sort()).toEqual(["delete businessEntries/dec2", "delete businessEntries/dec31", "delete businessEntries/nov30", "delete transactions/t-dec31", "delete transactions/t-nov30"]);
    // Left: the stall's 49,50 less the coffee.
    bothSay({ cash: 46 });
    monthTwice(DECEMBER, 49.5);
    await waitFor(() => expect(names()).toEqual(["stall"]));
    await waitFor(() => expect(storedNames()).toEqual(["stall"]), { timeout: 2000 });
  });

  it("refused: nothing is gone, the business included", async () => {
    const { action, names } = await mount(useDeleteBusiness);
    server.refuse = () => true;
    await act(() => action().mutateAsync("pharmacy").catch(() => {}));
    await settle();
    expect(names()).toEqual(["pharmacy", "stall"]);
    bothSay(START);
  });

  it("failing part-way: what went leaves the lists, the rest and the business stay — and again finishes it", async () => {
    // 230 more closings of 1,10 each, a pair of documents apiece: with the seed's 5 that is 465, over one batch of 450.
    const seed = SEED();
    for (let i = 0; i < 230; i++) {
      seed.businessEntries[`e${i}`] = entry(closingOf("pharmacy", day(2026, 10, 1 + (i % 31)), [1.1], [], "eurobank"), `te${i}`);
      seed.transactions[`te${i}`] = record("income", 1.1, day(2026, 10, 1 + (i % 31)), "pharmacy", `e${i}`, "eurobank");
    }
    resetMemoryFirestore(seed);
    const { action, names } = await mount(useDeleteBusiness);
    bothSay({ eurobank: 701.1, cash: -104.2 }); // 448,10 + 230 × 1,10
    server.refuse = () => server.writes.length === 1;
    await act(() => action().mutateAsync("pharmacy").catch(() => {}));
    const gone = server.writes[0];
    expect(gone.length).toBeLessThanOrEqual(450);
    expect(entries()).toHaveLength(234 - gone.filter((w) => w.includes("businessEntries/")).length);
    expect(names()).toEqual(["pharmacy", "stall"]);
    // No half pair: every record left still has its closing, on both sides.
    bothSay(moved(stored("transactions")));
    expect(entries().some((e) => e.businessId === "pharmacy")).toBe(true);

    server.refuse = undefined;
    await act(() => action().mutateAsync("pharmacy"));
    bothSay({ cash: 46 });
    await waitFor(() => expect(names()).toEqual(["stall"]));
  });
});
