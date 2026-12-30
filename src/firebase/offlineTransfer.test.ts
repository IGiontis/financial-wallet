import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { transferRecords } from "../features/transactions/transfers";
import type { Transaction } from "../shared/types/IndexTypes";
import { isAfterReading } from "../shared/utils/balance";
import { firestoreToDate } from "../shared/utils/dates";
import { saveTransfer } from "./firestore";

// A transfer written with no connection reaches the server hours later. The stand-in below stamps on arrival, as the server does.

const STAMP = vi.hoisted(() => ({ kind: "server's time" }));
const sent = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("./config", () => ({ db: {}, auth: {} }));
vi.mock("./firestoreApi", () => ({
  doc: (_db: unknown, col: string, id: string) => ({ col, id }),
  serverTimestamp: () => STAMP,
  writeBatch: () => ({ set: (_ref: unknown, row: Record<string, unknown>) => sent.rows.push(row), commit: async () => {} }),
}));

const TEN = new Date(2026, 10, 16, 10);
const ELEVEN = new Date(2026, 10, 16, 11);
const EIGHT_PM = new Date(2026, 10, 16, 20);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TEN);
  sent.rows = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The two halves as the server holds them once the connection is back, at eight. */
const arrived = () => sent.rows.map((row) => ({ ...row, createdAt: row.createdAt === STAMP ? EIGHT_PM : row.createdAt }) as unknown as Transaction);
const transfer = () => transferRecords({ id: "t", from: "a", to: "b", amount: 50, date: TEN, label: "a → b" });

it("keeps the hour it was written: a reading an hour later holds it already, on both cards", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await saveTransfer("u1", transfer());
  expect(arrived()).toHaveLength(2);
  for (const half of arrived()) {
    expect(firestoreToDate(half.createdAt)).toEqual(TEN);
    expect(isAfterReading(half, ELEVEN)).toBe(false);
  }
});

it("with a connection it takes the server's time, and a corrected one keeps the time it had", async () => {
  await saveTransfer("u1", transfer());
  expect(sent.rows.map((row) => row.createdAt)).toEqual([STAMP, STAMP]);
  sent.rows = [];
  await saveTransfer("u1", transfer(), TEN);
  expect(sent.rows.map((row) => row.createdAt)).toEqual([TEN, TEN]);
});
