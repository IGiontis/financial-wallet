import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Offline, Firestore answers a list from its own cache, and on a device that has never read that list it is an empty answer
// that only LOOKS like an empty list. `syncedList` must not hand it on as one.

const disk = vi.hoisted(() => ({ current: new Map<string, unknown>() }));
const server = vi.hoisted(() => ({
  answer: { fromCache: true, docs: [] as { id: string; data: () => object }[] },
  /** When the queue has gone. */
  landed: Promise.resolve(),
  /** All of the list in Firestore's cache, its queued writes marked. */
  held: [] as { id: string; metadata: { hasPendingWrites: boolean }; data: () => object }[],
}));

vi.mock("./config", () => ({ db: {} }));
vi.mock("../lib/readMeter", () => ({ meterRead: () => {} }));
vi.mock("../lib/localStore", () => ({
  localGet: async (key: string) => structuredClone(disk.current.get(key)),
  localSet: async (key: string, value: unknown) => void disk.current.set(key, structuredClone(value)),
  localDeletePrefix: async () => {},
}));
vi.mock("./firestoreApi", () => {
  class Timestamp {
    static fromMillis = (ms: number) => ({ ms });
  }
  return {
    collection: () => ({}),
    doc: () => ({}),
    query: () => ({}),
    where: () => ({}),
    deleteField: () => ({}),
    updateDoc: async () => {},
    FieldPath: class {},
    Timestamp,
    getDoc: async () => ({ data: () => ({}), metadata: { fromCache: true } }),
    waitForPendingWrites: () => server.landed,
    getDocsFromCache: async () => ({ docs: server.held }),
    getDocs: async () => ({
      docs: server.answer.docs,
      size: server.answer.docs.length,
      empty: server.answer.docs.length === 0,
      metadata: { fromCache: server.answer.fromCache },
    }),
  };
});

import { NO_ANSWER_YET, syncedList } from "./syncList";

beforeEach(() => {
  disk.current = new Map();
  server.answer = { fromCache: true, docs: [] };
  server.held = [];
  server.landed = Promise.resolve();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("syncedList, offline", () => {
  it("never read on this device and nothing in Firestore's cache: no answer yet — it fails (to be retried), it does not say «empty»", async () => {
    await expect(syncedList("bills", "u")).rejects.toMatchObject({ code: NO_ANSWER_YET });
    // Nothing stored either: the next start must still read it whole.
    expect(disk.current.size).toBe(0);
  });

  it("with this device's own copy: that copy, not the empty cache answer", async () => {
    // A copy due its weekly whole read, so the whole read is what runs.
    disk.current.set("sync:u:bills", { v: 1, rows: [{ id: "rent" }], cursor: 0, syncedAt: 0, fullAt: 0 });
    await expect(syncedList("bills", "u")).resolves.toEqual([{ id: "rent" }]);
  });

  it("a copy still good: shown with what this device saved meanwhile, which the changes query cannot find — and not kept as the server's word", async () => {
    const now = Date.now();
    const copy = { v: 1, rows: [{ id: "rent", amount: 500 }, { id: "power", amount: 80 }], cursor: now, syncedAt: now, fullAt: now };
    disk.current.set("sync:u:bills", copy);
    server.held = [
      { id: "rent", metadata: { hasPendingWrites: true }, data: () => ({ amount: 520 }) },
      { id: "gym", metadata: { hasPendingWrites: true }, data: () => ({ amount: 30 }) },
      // Not queued: Firestore's cache may be older than the copy, so its word is not taken.
      { id: "power", metadata: { hasPendingWrites: false }, data: () => ({ amount: 75 }) },
    ];
    await expect(syncedList("bills", "u")).resolves.toEqual([{ id: "rent", amount: 520 }, { id: "power", amount: 80 }, { id: "gym", amount: 30 }]);
    expect(disk.current.get("sync:u:bills")).toEqual(copy);
  });

  it("online but the queue does not go within 3 seconds: the server's answer, with what is still queued on it", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const now = Date.now();
    disk.current.set("sync:u:bills", { v: 1, rows: [{ id: "rent", amount: 500 }], cursor: now, syncedAt: now, fullAt: now });
    server.landed = new Promise(() => {});
    server.answer = { fromCache: false, docs: [{ id: "power", data: () => ({ amount: 80 }) }] };
    server.held = [{ id: "gym", metadata: { hasPendingWrites: true }, data: () => ({ amount: 30 }) }];
    const list = syncedList("bills", "u");
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    await expect(list).resolves.toEqual([{ id: "rent", amount: 500 }, { id: "power", amount: 80 }, { id: "gym", amount: 30 }]);
    // The copy holds what the server said, and only that.
    expect((disk.current.get("sync:u:bills") as { rows: unknown }).rows).toEqual([{ id: "rent", amount: 500 }, { id: "power", amount: 80 }]);
  });

  it("whatever Firestore's cache does hold is shown, as before", async () => {
    server.answer = { fromCache: true, docs: [{ id: "rent", data: () => ({ name: "Rent" }) }] };
    await expect(syncedList("bills", "u")).resolves.toEqual([{ id: "rent", name: "Rent" }]);
  });

  it("online, the server's empty answer is a genuinely empty list — and is kept on the device", async () => {
    server.answer = { fromCache: false, docs: [] };
    await expect(syncedList("bills", "u")).resolves.toEqual([]);
    expect(disk.current.get("sync:u:bills")).toMatchObject({ rows: [] });
  });
});
