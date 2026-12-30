import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// What goes wrong between a delete and the other devices: the app closed half-way, the log refused, a clock that is off, a
// write the server has not taken; and what a bulk change costs the reads after it. The real data layer on the in-memory Firestore, with a store for each device.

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

const meter = vi.hoisted(() => ({ reads: [] as string[] }));
vi.mock("../lib/readMeter", () => ({ meterRead: (label: string) => void meter.reads.push(label) }));

interface Commit {
  paths: string[];
}
/** What the server does with each batch, and which records are still only this device's word. */
const server = vi.hoisted(() => ({
  commits: [] as Commit[],
  /** Runs a write at the server's own time, whatever the device's clock says. */
  atItsTime: async <R,>(run: () => Promise<R>): Promise<R> => run(),
  before: undefined as ((batch: Commit, nth: number) => void | Promise<void>) | undefined,
  after: undefined as ((nth: number) => void) | undefined,
  pending: new Map<string, Record<string, unknown>>(),
  /** A record whose delete is on its way: the device's own reads leave it out already. */
  leaving: undefined as string | undefined,
  /** What Firestore bills for the lists: a read a document, a read per 1.000 counted, never less than one. */
  billed: 0,
  /** Just before a count is answered. */
  counting: undefined as (() => void) | undefined,
}));
vi.mock("./firestoreApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./firestoreApi")>();
  type Ref = { path: string };
  return {
    ...real,
    writeBatch: (...args: Parameters<typeof real.writeBatch>) => {
      const batch = real.writeBatch(...args);
      const sent: Commit = { paths: [] };
      for (const kind of ["set", "update", "delete"] as const) {
        const write = (batch[kind] as (...a: unknown[]) => unknown).bind(batch);
        Object.assign(batch, { [kind]: (ref: Ref, ...rest: unknown[]) => (sent.paths.push(`${kind} ${ref.path}`), write(ref, ...rest)) });
      }
      const commit = batch.commit.bind(batch);
      batch.commit = async () => {
        const nth = server.commits.length;
        await server.before?.(sent, nth);
        await server.atItsTime(commit);
        server.commits.push(sent);
        server.after?.(nth);
      };
      return batch;
    },
    updateDoc: (...args: Parameters<typeof real.updateDoc>) => server.atItsTime(() => real.updateDoc(...args)),
    setDoc: (...args: Parameters<typeof real.setDoc>) => server.atItsTime(() => real.setDoc(...args)),
    addDoc: (...args: Parameters<typeof real.addDoc>) => server.atItsTime(() => real.addDoc(...args)),
    getDocs: async (q: Parameters<typeof real.getDocs>[0]) => {
      const snap = await real.getDocs(q);
      server.billed += Math.max(snap.size, 1);
      if (server.pending.size === 0 && !server.leaving) return snap;
      const docs = snap.docs.filter((d) => d.id !== server.leaving).map((d) => {
        const mine = server.pending.get(d.id);
        return mine ? { id: d.id, ref: d.ref, data: () => ({ ...(d.data() as object), ...mine }), metadata: { hasPendingWrites: true, fromCache: false } } : d;
      });
      return { docs, size: docs.length, empty: docs.length === 0, metadata: snap.metadata };
    },
    getCountFromServer: async (q: Parameters<typeof real.getCountFromServer>[0]) => {
      server.counting?.();
      const answer = await real.getCountFromServer(q);
      server.billed += Math.max(Math.ceil(answer.data().count / 1000), 1);
      return answer;
    },
  };
});

import { memoryCollection, resetMemoryFirestore } from "../demo/memoryFirestore";
import { createTransaction, deleteDebtPayment, deleteInvestmentGoal, deleteTransaction, deleteTransfer, getTransactions, resetUserData, saveTransfer, syncDebtCash, updateTransaction } from "./firestore";
import { renamePayeeEverywhere } from "./names";
import type { TransferRecord } from "../features/transactions/transfers";
import type { DebtCashRecord } from "../features/debts/debtCash";

const U = "u1";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Each test starts later than the last: the user document of a start-up is shared for a few seconds by the clock. */
let T0 = new Date(2026, 10, 1, 9).getTime();
const devices = { phone: new Map<string, unknown>(), laptop: new Map<string, unknown>() };
/** The right time, and how far off each device's clock is. */
let time = T0;
const off = { phone: 0, laptop: 0 };
let using: keyof typeof devices = "phone";
const at = (ms: number) => {
  time = ms;
  vi.setSystemTime(time + off[using]);
};
const later = (ms: number) => at(time + ms);
const on = (device: keyof typeof devices) => {
  using = device;
  disk.current = devices[device];
  at(time);
};
server.atItsTime = async (run) => {
  vi.setSystemTime(time);
  try {
    return await run();
  } finally {
    at(time);
  }
};
const spend = (amount: number, extra: object = {}) => ({ userId: U, type: "expense", amount, date: new Date(T0 - 20 * DAY), createdAt: new Date(T0 - 20 * DAY), updatedAt: new Date(T0 - 20 * DAY), ...extra });

const list = async () => (await getTransactions(U)).map((t) => `${t.id} ${t.amount}`).sort();
const onServer = () => Object.entries(memoryCollection("transactions")).map(([id, t]) => `${id} ${String(t.amount)}`).sort();
const log = () => Object.keys((memoryCollection("users").u1.syncDeletes ?? {}) as object).sort();
const kept = (device: keyof typeof devices) => (devices[device].get(`sync:${U}:transactions`) as { rows: { id: string; amount: number }[] } | undefined)?.rows.map((r) => `${r.id} ${r.amount}`).sort();
const refused = (code = "permission-denied") => Object.assign(new Error(code), { code });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  T0 += 1000 * DAY;
  Object.assign(off, { phone: 0, laptop: 0 });
  at(T0);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  Object.assign(server, { commits: [], before: undefined, after: undefined, counting: undefined });
  server.pending.clear();
  devices.phone.clear();
  devices.laptop.clear();
  resetMemoryFirestore({
    users: { u1: { id: U } },
    // The last one changed later: a changes query from there no longer finds the others.
    transactions: { t1: spend(10), t2: spend(20), t3: spend(30, { updatedAt: new Date(T0 - 2 * DAY) }) },
    debtPayments: { p1: spend(5, { debtId: "d1" }) },
  });
  for (const device of ["phone", "laptop"] as const) {
    on(device);
    await list();
  }
  meter.reads.length = 0;
  at(T0 + 10 * MINUTE);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a delete and its entry in the log are one", () => {
  it("the app closed the moment the delete landed: the record comes back on neither device", async () => {
    on("phone");
    server.after = () => {
      throw new Error("the app was closed");
    };
    await expect(deleteTransaction(U, "t2")).rejects.toThrow("closed");
    expect(server.commits[0].paths).toEqual(["delete transactions/t2", "update users/u1"]);
    expect(log()).toEqual(["transactions__t2"]);
    for (const device of ["phone", "laptop"] as const) {
      on(device);
      later(MINUTE);
      expect(await list()).toEqual(["t1 10", "t3 30"]);
    }
    expect(meter.reads.filter((label) => label.includes("whole"))).toEqual([]);
  });

  it.each(["permission-denied", "not-found", "invalid-argument"])("the log refused (%s): the record is deleted all the same, once, and the refusal is said in the console", async (code) => {
    on("phone");
    server.before = ({ paths }) => {
      if (paths.includes("update users/u1")) throw refused(code);
    };
    await deleteTransaction(U, "t2");
    expect(server.commits.map((c) => c.paths)).toEqual([["delete transactions/t2"]]);
    expect(onServer()).toEqual(["t1 10", "t3 30"]);
    expect(kept("phone")).toEqual(["t1 10", "t3 30"]);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("an account with no document of its own: a record can still be deleted", async () => {
    resetMemoryFirestore({ transactions: { t1: spend(10), t2: spend(20) } });
    await deleteTransaction(U, "t2");
    expect(onServer()).toEqual(["t1 10"]);
    expect(memoryCollection("users")).toEqual({});
  });

  it("the delete itself refused: the error is told, nothing is gone, nothing is logged", async () => {
    on("phone");
    server.before = () => {
      throw refused();
    };
    await expect(deleteTransaction(U, "t2")).rejects.toMatchObject({ code: "permission-denied" });
    expect(onServer()).toHaveLength(3);
    expect(log()).toEqual([]);
    expect(kept("phone")).toEqual(["t1 10", "t2 20", "t3 30"]);
  });

  it("any other failure is not tried again without the log", async () => {
    let tries = 0;
    server.before = () => {
      tries++;
      throw refused("resource-exhausted");
    };
    await expect(deleteDebtPayment(U, "p1")).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(tries).toBe(1);
  });

  /** A goal whose deposits and their mirrors need two batches. */
  const bigGoal = (extra: Record<string, ReturnType<typeof spend>> = {}) => {
    const deposits = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`c${i}`, { ...spend(1), goalId: "g1", contributionType: "deposit" }]));
    const mirrors = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`m${i}`, spend(1, { type: "investment", goalId: "g1", isInvestmentTransaction: true, contributionType: "deposit" })]));
    resetMemoryFirestore({ users: { u1: { id: U } }, investmentGoals: { g1: { userId: U, name: "Trip" } }, investmentContributions: deposits, transactions: { ...mirrors, ...extra } });
  };

  it("a big delete changes what the goal had paid once, with its first batch", async () => {
    bigGoal({ hotel: spend(180, { fromGoalId: "g1", fromGoalAmount: 180 }) });
    await deleteInvestmentGoal(U, "g1");
    expect(server.commits).toHaveLength(2);
    expect(server.commits.map((c) => c.paths.filter((path) => path === "update transactions/hotel").length)).toEqual([1, 0]);
    expect(Object.keys(memoryCollection("transactions"))).toEqual(["hotel"]);
    expect(log()).toHaveLength(601);
  });

  it("no batch holds more than the server takes, whatever a goal had paid", async () => {
    bigGoal(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`e${i}`, spend(1, { fromGoalId: "g1", fromGoalAmount: 1 })])));
    await deleteInvestmentGoal(U, "g1");
    expect(Math.max(...server.commits.map((c) => c.paths.length))).toBeLessThanOrEqual(451);
    expect(server.commits.flatMap((c) => c.paths).filter((path) => path.startsWith("update transactions/"))).toHaveLength(1000);
    const left = Object.values(memoryCollection("transactions"));
    expect(left).toHaveLength(1000);
    expect(left.some((t) => "fromGoalId" in t)).toBe(false);
  });

  it("a big delete that stops half-way: what went is logged, what did not is not", async () => {
    bigGoal();
    server.before = (_, nth) => {
      if (nth === 1) throw refused("unavailable");
    };
    await expect(deleteInvestmentGoal(U, "g1")).rejects.toMatchObject({ code: "unavailable" });
    const left = [...Object.keys(memoryCollection("transactions")), ...Object.keys(memoryCollection("investmentContributions"))];
    expect(left).toHaveLength(150);
    expect(log()).toHaveLength(450);
    expect(log().some((key) => left.includes(key.split("__")[1]))).toBe(false);
    expect(memoryCollection("investmentGoals")).toHaveProperty("g1");
  });
});

describe("a debt's record written again under its fixed id", () => {
  const cash = (amount: number) => ({ id: "debt_d1", type: "expense", amount, date: new Date(T0), categoryId: "", description: "x", debtId: "d1" }) as unknown as DebtCashRecord;

  it("within two minutes of its delete: both devices keep it, now and at every later visit", async () => {
    on("phone");
    await syncDebtCash(U, [cash(50)], []);
    later(MINUTE);
    on("laptop");
    expect(await list()).toContain("debt_d1 50");
    on("phone");
    await syncDebtCash(U, [], ["debt_d1"], ["debt_d1"]);
    expect(log()).toEqual(["transactions__debt_d1"]);
    later(MINUTE / 2);
    server.after = () => {
      throw new Error("the app was closed");
    };
    await expect(syncDebtCash(U, [cash(60)], [])).rejects.toThrow("closed");
    server.after = undefined;
    expect(log()).toEqual([]);
    for (const wait of [MINUTE, DAY, 8 * DAY]) {
      later(wait);
      for (const device of ["phone", "laptop"] as const) {
        on(device);
        expect(await list()).toEqual(onServer());
      }
    }
    expect(onServer()).toContain("debt_d1 60");
  });
});

describe("clocks that are off", () => {
  const clocks = [-365 * DAY, -DAY, -60 * MINUTE, 0, 60 * MINUTE, DAY, 365 * DAY];

  it.each(clocks)("a phone off by %d ms adds, changes and deletes: the laptop has the server's list at every step", async (wrong) => {
    off.phone = wrong;
    on("phone");
    await list();
    const id = await createTransaction(U, { type: "expense", amount: 77, date: new Date(T0 - 400 * DAY), categoryId: "c", description: "x" }, "new");
    await updateTransaction("t2", { amount: 25 });
    const seen = async (expected: string[]) => {
      for (const device of ["laptop", "phone"] as const) {
        later(MINUTE);
        on(device);
        expect(await list()).toEqual(expected);
      }
    };
    await seen([`${id} 77`, "t1 10", "t2 25", "t3 30"]);
    await deleteTransaction(U, id);
    await deleteTransaction(U, "t2");
    await seen(["t1 10", "t3 30"]);
    later(6 * DAY);
    await seen(["t1 10", "t3 30"]);
  });

  it.each(clocks)("a clear on a phone off by %d ms reaches the laptop at its next visit, and is read whole once", async (wrong) => {
    off.phone = wrong;
    on("phone");
    await resetUserData(U, { transactions: true });
    on("laptop");
    meter.reads.length = 0;
    for (let visit = 0; visit < 3; visit++) {
      later(MINUTE);
      expect(await list()).toEqual([]);
    }
    expect(meter.reads.filter((label) => label.includes("whole"))).toHaveLength(1);
  });

  it("a new device, after a clear long ago, reads whole once", async () => {
    on("phone");
    await resetUserData(U, { transactions: true });
    later(DAY);
    on("laptop");
    devices.laptop.clear();
    meter.reads.length = 0;
    for (let visit = 0; visit < 3; visit++) {
      later(MINUTE);
      await list();
    }
    expect(meter.reads.filter((label) => label.includes("whole"))).toHaveLength(1);
  });

  it("a transfer deleted on a phone an hour ahead, then saved again by a laptop that had not heard: it stays on both", async () => {
    const half = (part: "out" | "in") => ({ id: `xfer_x1_${part}`, type: part === "out" ? "expense" : "income", amount: 5, date: new Date(T0), categoryId: "transfer", description: "x", transferId: "x1", transferPart: part }) as unknown as TransferRecord;
    const both = [half("out"), half("in")];
    off.phone = 60 * MINUTE;
    on("phone");
    await saveTransfer(U, both);
    later(MINUTE);
    await list();
    on("laptop");
    await list();
    on("phone");
    later(MINUTE);
    await deleteTransfer(U, "x1");
    on("laptop");
    later(1000);
    await saveTransfer(U, both);
    for (const wait of [MINUTE, 8 * DAY, MINUTE]) {
      later(wait);
      for (const device of ["laptop", "phone"] as const) {
        on(device);
        expect(await list()).toEqual(onServer());
      }
    }
    expect(onServer()).toContain("xfer_x1_out 5");
  });

  it("opened a year ahead, a device does not empty the log the others have not read", async () => {
    on("phone");
    await deleteTransaction(U, "t2");
    off.laptop = 365 * DAY;
    on("laptop");
    await list();
    expect(log()).toEqual(["transactions__t2"]);
  });

  it("read whole while the clock was a year ahead: read whole again once it is right", async () => {
    off.laptop = 365 * DAY;
    on("laptop");
    await list();
    off.laptop = 0;
    meter.reads.length = 0;
    for (let visit = 0; visit < 3; visit++) {
      later(DAY);
      await list();
    }
    expect(meter.reads.filter((label) => label.includes("whole"))).toHaveLength(1);
  });
});

describe("a delete the server refuses after all", () => {
  it.each([
    ["the changes", 0],
    ["the whole list", 8 * DAY],
  ])("while %s were being read: the record is still there at the next visit", async (_, wait) => {
    on("phone");
    later(wait);
    server.before = async () => {
      // Another read of the list, with the delete still on its way.
      later(6000);
      server.leaving = "t2";
      await list();
      server.leaving = undefined;
      throw refused();
    };
    await expect(deleteTransaction(U, "t2")).rejects.toMatchObject({ code: "permission-denied" });
    server.before = undefined;
    later(MINUTE);
    expect(await list()).toEqual(["t1 10", "t2 20", "t3 30"]);
    expect(kept("phone")).toEqual(["t1 10", "t2 20", "t3 30"]);
  });
});

describe("a change the server has not taken yet", () => {
  it("is shown, but never kept as the server's word: refused, the right amount is back", async () => {
    on("phone");
    const edited = new Date(Date.now());
    await updateTransaction("t2", { notes: "x" });
    server.pending.set("t2", { amount: 999, updatedAt: edited });
    expect(await list()).toContain("t2 999");
    expect(kept("phone")).toEqual(["t1 10", "t2 20", "t3 30"]);
    server.pending.clear();
    later(MINUTE);
    expect(await list()).toEqual(onServer());
  });

  it("during a whole read: the copy keeps the row it had, is not read whole again, and takes what the server decides", async () => {
    on("laptop");
    await updateTransaction("t2", { amount: 21 });
    // And something after it, which the phone's whole read takes in.
    later(60 * MINUTE);
    await updateTransaction("t1", { amount: 11 });
    on("phone");
    later(8 * DAY);
    meter.reads.length = 0;
    server.pending.set("t2", { amount: 999, updatedAt: null });
    for (let visit = 0; visit < 3; visit++) {
      later(MINUTE);
      expect(await list()).toContain("t2 999");
    }
    expect(kept("phone")).toEqual(["t1 11", "t2 20", "t3 30"]);
    // Refused: what the laptop had written is what stands.
    server.pending.clear();
    later(MINUTE);
    expect(await list()).toEqual(["t1 11", "t2 21", "t3 30"]);
    expect(kept("phone")).toEqual(onServer());
    expect(meter.reads.filter((label) => label.includes("whole"))).toHaveLength(1);
  });

  it("on a device's first read: no copy is taken until the server has answered", async () => {
    on("phone");
    devices.phone.clear();
    server.pending.set("t2", { amount: 999, updatedAt: null });
    expect(await list()).toContain("t2 999");
    expect(kept("phone")).toBeUndefined();
  });
});

describe("a payee renamed on many records", () => {
  const MANY = 300;
  const ids = Array.from({ length: MANY }, (_, i) => `r${i}`);
  /** What one opening of the list costs, and that it shows what the server holds. */
  const opening = async (device: keyof typeof devices, wait = 10 * MINUTE) => {
    later(wait);
    on(device);
    server.billed = 0;
    const rows = await getTransactions(U);
    expect(shown(rows)).toEqual(shown(Object.entries(memoryCollection("transactions")).map(([id, t]) => ({ ...t, id }))));
    return server.billed;
  };
  const shown = (rows: object[]) => (rows as { id: string; amount: number; description: string }[]).map((t) => `${t.id} ${t.amount} ${t.description}`).sort();
  /** A record as some other write left it, whatever the app would have done. */
  const put = (id: string, data: object) => resetMemoryFirestore({ ...Object.fromEntries(["users", "debtPayments"].map((name) => [name, memoryCollection(name)])), transactions: { ...memoryCollection("transactions"), [id]: data as Record<string, unknown> } });

  const manyRecords = async (count = MANY) => {
    resetMemoryFirestore({
      users: { u1: { id: U } },
      transactions: Object.fromEntries(Array.from({ length: count }, (_, i) => [`r${i}`, spend(i, { description: "Lidl", updatedAt: new Date(T0 - 20 * DAY - i * 2 * MINUTE) })])),
    });
    for (const device of ["phone", "laptop"] as const) {
      devices[device].clear();
      on(device);
      await list();
    }
  };
  beforeEach(() => manyRecords());

  it("is read once by each device, and then not again at every opening", async () => {
    on("phone");
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    const phone: number[] = [];
    const laptop: number[] = [];
    for (let i = 0; i < 6; i++) {
      phone.push(await opening("phone"));
      laptop.push(await opening("laptop"));
    }
    expect({ phone, laptop }).toEqual({ phone: [MANY, 2, 2, 2, 2, 2], laptop: [MANY, 2, 2, 2, 2, 2] });
    // Something new a while later, and the minute before it holds nothing else: one read again.
    later(5 * MINUTE);
    await createTransaction(U, { type: "expense", amount: 7, date: new Date(T0), categoryId: "c", description: "x" }, "new");
    expect([await opening("phone"), await opening("phone")]).toEqual([2, 1]);
  });

  it("another device changed one of them while the rename was going up: its change is shown at once", async () => {
    on("phone");
    server.before = async () => {
      server.before = undefined;
      on("laptop");
      await updateTransaction("r7", { amount: 999 });
      on("phone");
    };
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    expect(memoryCollection("transactions").r7).toMatchObject({ amount: 999, description: "Lidl Γλυφάδα" });
    // The rename wrote over the time of that change, so nothing but reading the record tells of it.
    expect(await opening("phone")).toBe(MANY);
    expect(kept("phone")).toContain("r7 999");
  });

  it("another device changes, deletes and adds within the same minute: all of it arrives, and only that is read", async () => {
    on("phone");
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    await opening("phone", 1000);
    on("laptop");
    later(1000);
    await updateTransaction("r7", { amount: 999 });
    await deleteTransaction(U, "r8");
    await createTransaction(U, { type: "expense", amount: 7, date: new Date(T0), categoryId: "c", description: "x" }, "new");
    expect(await opening("phone")).toBe(2 + 1);
  });

  it("a record stamped before the rename and seen only after it: the count tells, and the minute is read again", async () => {
    on("phone");
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    const renamedAt = time;
    await opening("phone");
    put("late", spend(55, { description: "late", updatedAt: new Date(renamedAt - MINUTE / 2) }));
    expect(await opening("phone")).toBe(1 + 1 + MANY + 1);
    expect(await opening("phone")).toBe(2);
  });

  it("changed between the two questions: read again rather than believed", async () => {
    on("phone");
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    await opening("phone");
    server.counting = () => {
      put("r7", { ...memoryCollection("transactions").r7, amount: 999, updatedAt: new Date(time) });
    };
    expect(await opening("phone")).toBe(1 + 1 + MANY);
  });

  it("the count refused: the minute is read, as before", async () => {
    on("phone");
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    await opening("phone");
    server.counting = () => {
      throw refused();
    };
    expect(await opening("phone")).toBe(1 + MANY);
    expect(meter.reads.filter((label) => label.includes("whole"))).toHaveLength(2);
  });

  it("stopped half-way: what went through is shown on both, what did not keeps its name, and it can be run again", async () => {
    await manyRecords(1000);
    const all = Array.from({ length: 1000 }, (_, i) => `r${i}`);
    on("phone");
    server.before = (_, nth) => {
      if (nth === 1) throw refused("unavailable");
    };
    await expect(renamePayeeEverywhere(U, all, "Lidl Γλυφάδα")).rejects.toMatchObject({ code: "unavailable" });
    server.before = undefined;
    for (const device of ["phone", "laptop"] as const) expect([await opening(device), await opening(device)]).toEqual([450, 2]);
    on("phone");
    await renamePayeeEverywhere(U, all, "Lidl Γλυφάδα");
    for (const device of ["phone", "laptop"] as const) expect([await opening(device), await opening(device)]).toEqual([1001, 2]);
  });

  it.each([-365 * DAY, -DAY, -30_000, 30_000, DAY, 365 * DAY])("on a device whose clock is off by %d ms: read once, and nothing is missed", async (wrong) => {
    off.phone = wrong;
    on("phone");
    await list();
    await renamePayeeEverywhere(U, ids, "Lidl Γλυφάδα");
    expect([await opening("phone"), await opening("phone")]).toEqual([MANY, 2]);
    on("laptop");
    await updateTransaction("r7", { amount: 999 });
    expect([await opening("phone"), await opening("laptop")]).toEqual([2, MANY]);
  });
});
