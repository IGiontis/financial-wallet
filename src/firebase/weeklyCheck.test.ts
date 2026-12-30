import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What the weekly whole read says it corrected, against what was really put wrong behind the devices' backs. The real sync on
// the in-memory Firestore, with a store for each device.

vi.mock("../demo/demoMode", async (importOriginal) => ({ ...(await importOriginal<object>()), isDemo: () => true }));
vi.mock("./config", () => ({ db: {} }));

const disk = vi.hoisted(() => ({ current: new Map<string, unknown>() }));
vi.mock("../lib/localStore", () => ({
  localGet: async (key: string) => structuredClone(disk.current.get(key)),
  localSet: async (key: string, value: unknown) => void disk.current.set(key, structuredClone(value)),
  localDeletePrefix: async (prefix: string) => {
    for (const key of [...disk.current.keys()]) if (key.startsWith(prefix)) disk.current.delete(key);
  },
}));

const server = vi.hoisted(() => ({ userWrites: [] as unknown[], counts: 0, whole: 0, noCount: false, noChanges: false }));
vi.mock("./firestoreApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./firestoreApi")>();
  return {
    ...real,
    updateDoc: (...args: Parameters<typeof real.updateDoc>) => {
      server.userWrites.push(args[1]);
      return real.updateDoc(...args);
    },
    getDocs: async (q: Parameters<typeof real.getDocs>[0]) => {
      const { filters, collectionPath } = q as unknown as { filters: object[]; collectionPath: string };
      if (server.noChanges && filters.length > 1) throw Object.assign(new Error("x"), { code: "unavailable" });
      if (filters.length === 1 && collectionPath === "transactions") server.whole++;
      return real.getDocs(q);
    },
    getCountFromServer: async (q: Parameters<typeof real.getCountFromServer>[0]) => {
      server.counts++;
      if (server.noCount) throw Object.assign(new Error("x"), { code: "permission-denied" });
      return real.getCountFromServer(q);
    },
  };
});

import { memoryCollection, resetMemoryFirestore } from "../demo/memoryFirestore";
import { deleteTransaction, getBills, getTransactions, updateTransaction } from "./firestore";
import { forgetAllLocal, noteReset } from "./syncList";
import { SEND_AFTER_MS } from "./weeklyCheck";

const U = "u1";
const DAY = 24 * 60 * 60 * 1000;
let T0 = new Date(2026, 10, 1, 9).getTime();
const devices = { phone: new Map<string, unknown>(), laptop: new Map<string, unknown>() };
const on = (device: keyof typeof devices) => void (disk.current = devices[device]);
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const spend = (amount: number, daysAgo: number) => ({ userId: U, type: "expense", amount, date: new Date(T0 - 30 * DAY), updatedAt: new Date(T0 - daysAgo * DAY) });
type Records = Record<string, Record<string, unknown>>;
/** The records changed on the server with nothing said: no new `updatedAt`, no entry in the log. */
const quietly = (change: (records: Records) => void) => {
  const records: Records = memoryCollection("transactions");
  change(records);
  resetMemoryFirestore({ users: memoryCollection("users"), bills: memoryCollection("bills"), transactions: records });
};
const told = () => memoryCollection("users").u1.syncCheck as Record<string, Record<string, number>> | undefined;
/** Opens the app: both lists, and long enough for the findings to go. */
const open = async () => {
  const [records] = await Promise.all([getTransactions(U), getBills(U)]);
  await later(SEND_AFTER_MS);
  return records;
};
const onServer = () => Object.entries(memoryCollection("transactions")).map(([id, t]) => `${id} ${String(t.amount)}`).sort();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime((T0 += 1000 * DAY));
  Object.assign(server, { userWrites: [], counts: 0, noCount: false, noChanges: false });
  resetMemoryFirestore({
    users: { u1: { id: U } },
    transactions: { t1: spend(10, 20), t2: spend(20, 15), t3: spend(30, 10), t4: spend(40, 5) },
    bills: { b1: { userId: U, name: "Water", amount: 40, updatedAt: new Date(T0 - 9 * DAY) } },
  });
  for (const device of ["laptop", "phone"] as const) {
    devices[device].clear();
    on(device);
    await open();
  }
});
afterEach(() => void vi.useRealTimers());

describe("what the weekly read corrected", () => {
  it("nothing, when all that happened meanwhile would have come with the changes", async () => {
    on("laptop");
    await later(3 * DAY);
    await updateTransaction("t1", { amount: 11 });
    await deleteTransaction(U, "t2");
    on("phone");
    await later(5 * DAY);
    const records = await open();
    expect(records.map((t) => `${t.id} ${t.amount}`).sort()).toEqual(onServer());
    expect(told()).toEqual({ transactions: { reads: 1 }, bills: { reads: 1 } });
  });

  it.each<[string, object, (all: Records) => void]>([
    ["one record the device never heard of", { added: 1 }, (all) => (all.t5 = spend(50, 12))],
    ["two that are gone", { removed: 2 }, (all) => ["t1", "t2"].forEach((id) => delete all[id])],
    ["another amount, which no count can tell", { changed: 1, missed: 1 }, (all) => (all.t1 = spend(99, 20))],
    [
      "one more and one less, which make the same count",
      { added: 1, removed: 1, missed: 1 },
      (all) => {
        all.t5 = spend(50, 12);
        delete all.t1;
      },
    ],
  ])("%s", async (_, found, change) => {
    quietly(change);
    await later(DAY);
    await open();
    expect(told()).toBeUndefined();
    await later(7 * DAY);
    const records = await open();
    expect(records.map((t) => `${t.id} ${t.amount}`).sort()).toEqual(onServer());
    expect(told()).toEqual({ transactions: { reads: 1, off: 1, ...found }, bills: { reads: 1 } });
  });

  it("the count not answered: said, and the list is there all the same", async () => {
    server.noCount = true;
    quietly((all) => void delete all.t1);
    await later(8 * DAY);
    expect(await open()).toHaveLength(3);
    expect(told()).toEqual({ transactions: { reads: 1, off: 1, removed: 1, notCounted: 1 }, bills: { reads: 1, notCounted: 1 } });
  });

  it("a whole read made for another reason is no weekly check", async () => {
    await later(DAY);
    server.noChanges = true;
    await open();
    server.noChanges = false;
    await later(DAY);
    on("laptop");
    await noteReset(U);
    on("phone");
    await later(8 * DAY);
    await open();
    expect(server.counts).toBe(0);
    expect(told()).toBeUndefined();
  });
});

describe("what it costs and what it carries", () => {
  it("one write a week for all the lists, a list read on another day waiting for the next; two devices add up", async () => {
    // The phone's bills are read whole on another day than its records.
    await later(4 * DAY);
    disk.current.delete(`sync:${U}:bills`);
    await open();
    server.userWrites.length = 0;
    server.whole = 0;
    const written: number[] = [];
    for (let day = 0; day < 28; day++) {
      await later(DAY);
      const before = server.userWrites.length;
      await open();
      if (server.userWrites.length > before) written.push(day);
    }
    expect(written.length).toBeLessThanOrEqual(4);
    expect(server.userWrites).toHaveLength(written.length);
    for (const [i, day] of written.entries()) if (i > 0) expect(day - written[i - 1]).toBeGreaterThanOrEqual(7);
    const phone = told()!;
    // Each whole read is told once: those gone, and those still on the device.
    const waiting = (devices.phone.get(`sync:${U}:check`) as { lists: Record<string, { reads: number }> }).lists.transactions?.reads ?? 0;
    expect(server.whole).toBeGreaterThanOrEqual(3);
    expect(phone.transactions.reads + waiting).toBe(server.whole);
    on("laptop");
    await open();
    expect(told()!.transactions.reads).toBe(phone.transactions.reads + 1);
  });

  it("one read a list for its count, and nothing but numbers by collection", async () => {
    quietly((all) => void (all.t1 = spend(99, 20)));
    await later(8 * DAY);
    await open();
    expect(server.counts).toBe(2);
    expect(server.userWrites).toHaveLength(1);
    expect(JSON.stringify(told())).toBe('{"transactions":{"reads":1,"off":1,"missed":1,"changed":1},"bills":{"reads":1}}');
  });

  it("signed out before it went: nothing is written, nothing stays on the device", async () => {
    await later(8 * DAY);
    await Promise.all([getTransactions(U), getBills(U)]);
    await later(1000);
    await forgetAllLocal();
    await later(SEND_AFTER_MS);
    expect(server.userWrites).toEqual([]);
    expect(devices.phone.size).toBe(0);
  });
});
