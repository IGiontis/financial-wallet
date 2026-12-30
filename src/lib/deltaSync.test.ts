import { describe, it, expect } from "vitest";
import { CLOCK_SKEW_MS, CURSOR_OVERLAP_MS, DELETE_LOG_KEEP_MS, deletesOnTheirWay, expiredLogKeys, FULL_SYNC_EVERY_MS, logEntries, logKey, mergeChanges, needsFullSync, newestUpdate, rowsInOverlap, rowsOutOfStep, SYNC_VERSION, type SyncState } from "./deltaSync";

// What can go wrong here is money shown that no longer exists (a delete that never arrives) or money missing that does
// (a record dropped as deleted when it was written again).

interface Row {
  id: string;
  amount: number;
  updatedAt?: Date;
}

const T0 = Date.UTC(2026, 9, 12, 12, 0, 0);
const at = (ms: number) => new Date(T0 + ms);
const updatedMs = (row: Row) => row.updatedAt?.getTime() ?? 0;
const state = (over: Partial<SyncState<Row>> = {}): SyncState<Row> => ({ v: SYNC_VERSION, rows: [], cursor: T0, syncedAt: T0, fullAt: T0, ...over });
const total = (rows: Row[]) => Math.round(rows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100;

describe("when the whole list is read", () => {
  it("the first time on a device, and when the copy is from another version", () => {
    expect(needsFullSync(undefined, T0)).toBe(true);
    expect(needsFullSync({ ...state(), v: SYNC_VERSION - 1 }, T0)).toBe(true);
    expect(needsFullSync(state(), T0 + 1000)).toBe(false);
  });

  it("once a week anyway", () => {
    expect(needsFullSync(state({ syncedAt: T0 + FULL_SYNC_EVERY_MS }), T0 + FULL_SYNC_EVERY_MS)).toBe(false);
    expect(needsFullSync(state({ syncedAt: T0 + FULL_SYNC_EVERY_MS }), T0 + FULL_SYNC_EVERY_MS + 1)).toBe(true);
  });

  it("when the device last asked longer ago than deletions are kept", () => {
    // Its last full read is recent, but the log may have dropped deletions it never saw.
    const s = state({ fullAt: T0 + DELETE_LOG_KEEP_MS, syncedAt: T0 });
    expect(needsFullSync(s, T0 + DELETE_LOG_KEEP_MS + 1)).toBe(true);
  });

  it("again, when the copy says it was read on a day far ahead: a clock that was wrong", () => {
    expect(needsFullSync(state({ fullAt: T0 + 365 * 86_400_000, syncedAt: T0 }), T0)).toBe(true);
  });

  it("when another device cleared the data in bulk: another clear than the one seen, whatever the clocks say", () => {
    expect(needsFullSync(state({ resetAt: 0 }), T0 + 1000, 0)).toBe(false);
    expect(needsFullSync(state({ resetAt: T0 - 5 }), T0 + 1000, T0 - 5)).toBe(false);
    for (const clear of [T0 - 86_400_000, T0 + 500, T0 + 86_400_000]) expect(needsFullSync(state({ resetAt: T0 - 5 }), T0 + 1000, clear)).toBe(true);
    // Never looked: any clear there is may be news.
    expect(needsFullSync(state(), T0 + 1000, T0 - 1)).toBe(true);
    expect(needsFullSync(state(), T0 + 1000, 0)).toBe(false);
    // The server not reached: nothing to go by.
    expect(needsFullSync(state({ resetAt: T0 }), T0 + 1000, undefined)).toBe(false);
  });
});

describe("merging what changed", () => {
  const held: Row[] = [
    { id: "a", amount: 10, updatedAt: at(-3_600_000) },
    { id: "b", amount: 20, updatedAt: at(-3_600_000) },
    { id: "c", amount: 30, updatedAt: at(-3_600_000) },
  ];

  it("replaces a changed record and adds a new one, once each", () => {
    const changed = [
      { id: "b", amount: 25, updatedAt: at(1000) },
      { id: "d", amount: 5, updatedAt: at(2000) },
      // The overlap before the cursor sends one back unchanged; it must not double.
      { id: "a", amount: 10, updatedAt: at(-3_600_000) },
    ];
    const rows = mergeChanges(held, changed, [], "transactions", updatedMs);

    expect(rows.map((r) => r.id).sort()).toEqual(["a", "b", "c", "d"]);
    // Second way: the old total, less the old b, plus the new b and d.
    expect(total(rows)).toBe(60 - 20 + 25 + 5);
  });

  it("drops a record deleted on another device", () => {
    const rows = mergeChanges(held, [], [{ c: "transactions", id: "c", at: T0 }], "transactions", updatedMs);
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
    expect(total(rows)).toBe(30);
  });

  it("ignores deletions from another collection", () => {
    const rows = mergeChanges(held, [], [{ c: "billPayments", id: "c", at: T0 }], "transactions", updatedMs);
    expect(rows).toHaveLength(3);
  });

  it("keeps a record written again under a deleted id — a debt's interest coming back", () => {
    // Deleted at T0, written again ten minutes later under the same id.
    const again = { id: "debtint_p1", amount: 4.12, updatedAt: at(10 * 60 * 1000) };
    const rows = mergeChanges(held, [again], [{ c: "transactions", id: "debtint_p1", at: T0 }], "transactions", updatedMs);
    expect(rows.find((r) => r.id === "debtint_p1")?.amount).toBe(4.12);
  });

  it("goes by the server's time to the millisecond; an older entry, by a device's clock, gets two minutes more", () => {
    const x: Row[] = [{ id: "x", amount: 7, updatedAt: at(60_000) }];
    const left = (stamp: unknown) => mergeChanges(x, [], logEntries({ transactions__x: stamp }), "transactions", updatedMs).length;
    expect([at(59_999), at(60_000)].map(left)).toEqual([1, 0]);
    expect([T0 + 60_000 - CLOCK_SKEW_MS - 1, T0 + 60_000 - CLOCK_SKEW_MS].map(left)).toEqual([1, 0]);
  });

  it("does nothing for a deletion of something never held", () => {
    const rows = mergeChanges(held, [], [{ c: "transactions", id: "zzz", at: T0 }], "transactions", updatedMs);
    expect(rows).toEqual(held);
  });
});

describe("the minute before the cursor", () => {
  const at = (ms: number) => ({ ms });
  const count = (cursor: number, ...times: number[]) => rowsInOverlap(times.map(at), cursor, (row) => row.ms);
  const C = 1_000_000;

  it("holds what was changed in it, its own moment included and its first one not", () => {
    expect(count(C, C, C, C - 1, C - CURSOR_OVERLAP_MS + 1)).toBe(4);
    expect(count(C, C + 1, C - CURSOR_OVERLAP_MS, 0)).toBe(0);
  });

  it("never holds records with no `updatedAt`, in a list where none has one either", () => {
    expect(count(0, 0, 0, 0, 0)).toBe(0);
  });
});

describe("how far a list is from the server's", () => {
  const row = (id: string, amount: number, date = new Date(5)) => ({ id, amount, date });

  it("is counted by record: new, different in anything, gone", () => {
    const held = [row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
    expect(rowsOutOfStep(held, [row("e", 1), row("b", 2.01), row("a", 1), row("c", 3, new Date(6))])).toEqual({ added: 1, changed: 2, removed: 1 });
  });

  it("is nothing for the same records, whatever the order of the list and of the fields", () => {
    expect(rowsOutOfStep([row("a", 1), row("b", 2)], [{ date: new Date(5), amount: 2, id: "b" }, row("a", 1)])).toEqual({ added: 0, changed: 0, removed: 0 });
  });
});

describe("the cursor", () => {
  it("is the newest update held, and 0 for records that carry none", () => {
    expect(newestUpdate([{ id: "a", amount: 1, updatedAt: at(5) }, { id: "b", amount: 1, updatedAt: at(9) }, { id: "c", amount: 1 }], updatedMs)).toBe(T0 + 9);
    expect(newestUpdate([{ id: "c", amount: 1 }], updatedMs)).toBe(0);
  });
});

describe("the deletion log on the user's document", () => {
  it("reads back one entry per field, skipping anything malformed", () => {
    const log = {
      [logKey("transactions", "t1")]: at(0),
      [logKey("transactions", "debt_x")]: { toMillis: () => T0 + 5 },
      [logKey("bills", "old")]: T0,
      // A delete on its way, not stamped yet: it may still be refused.
      [logKey("transactions", "going")]: null,
      broken: T0,
      transactions__t2: "yesterday",
    };
    expect(logEntries(log)).toEqual([
      { c: "transactions", id: "t1", at: T0 },
      { c: "transactions", id: "debt_x", at: T0 + 5 },
      { c: "bills", id: "old", at: T0 + CLOCK_SKEW_MS },
    ]);
    expect(logEntries(undefined)).toEqual([]);
  });

  it("drops entries only once they are older than the keeping time", () => {
    const log = { old: T0 - DELETE_LOG_KEEP_MS - 1, young: T0 - DELETE_LOG_KEEP_MS + 1, junk: "x" };
    expect(expiredLogKeys(log, T0).sort()).toEqual(["junk", "old"]);
    const stamped = { old: at(-DELETE_LOG_KEEP_MS - 1), young: at(-DELETE_LOG_KEEP_MS), newest: at(0), going: null };
    expect(expiredLogKeys(stamped, T0)).toEqual(["old"]);
  });

  it("a device a year ahead drops only what is old next to the newest deletion", () => {
    const year = T0 + 365 * 86_400_000;
    expect(expiredLogKeys({ old: at(-DELETE_LOG_KEEP_MS - 1), t1: at(0), t2: at(-86_400_000), byClock: T0 }, year)).toEqual(["old"]);
  });
});

describe("deletes on their way", () => {
  it("are the ones the server has not stamped yet, of that collection alone", () => {
    const log = { [logKey("transactions", "a__b")]: null, [logKey("transactions", "stamped")]: new Date(), [logKey("transactions", "old")]: 5, [logKey("debts", "c")]: null };
    expect([...deletesOnTheirWay(log, "transactions")]).toEqual(["a__b"]);
    expect(deletesOnTheirWay(undefined, "transactions").size).toBe(0);
  });
});
