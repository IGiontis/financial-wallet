import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useOpeningBalance } from "./useOpeningBalance";

// Which reading the balance counts from. The sums inside a reading are `accountsUtils.test.ts`.
const stored = vi.hoisted(() => ({ values: {} as Record<string, unknown>, transactions: [] as unknown[] | undefined, loading: false, missing: false }));
vi.mock("./useWorkspaceSetting", () => ({
  useWorkspaceSetting: (key: string, initial: unknown) => [stored.values[key] ?? initial, () => {}],
  useWorkspaceMissing: () => stored.missing,
}));
vi.mock("../../features/transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: stored.transactions, isLoading: stored.loading }) }));

const bank = { id: "b1", name: "Bank", kind: "bank" };
const cash = { id: "c1", name: "Cash", kind: "cash" };
const reading = (id: string, at: Date, amounts: Record<string, number>) => ({ id, at: at.toISOString(), amounts });

beforeEach(() => {
  stored.values = { "money-accounts": [bank, cash] };
  stored.transactions = [];
  stored.loading = false;
  stored.missing = false;
});

describe("useOpeningBalance", () => {
  it("with no reading there is nothing to count from", () => {
    const { result } = renderHook(() => useOpeningBalance());
    expect(result.current).toEqual({ opening: undefined, anchors: [], source: undefined, isLoading: false, missing: false });
  });

  it("counts from the latest reading, all accounts together, whatever order they were stored in", () => {
    const newer = new Date(2026, 11, 20, 19, 30);
    const older = new Date(2026, 11, 1, 9);
    stored.values["balance-check-ins"] = [reading("2", newer, { b1: 1200.5, c1: 40 }), reading("1", older, { b1: 900, c1: 60 })];
    const { result } = renderHook(() => useOpeningBalance());
    expect(result.current.opening).toMatchObject({ amount: 1240.5, at: newer });
    expect(result.current.source).toBe("readings");
    expect(result.current.anchors.map((a) => a.amount)).toEqual([960, 1240.5]);
  });

  it("says the records are still loading, or have never come", () => {
    stored.transactions = undefined;
    stored.loading = true;
    const { result } = renderHook(() => useOpeningBalance());
    expect(result.current.isLoading).toBe(true);
    expect(result.current.missing).toBe(true);
  });

  it("the records are here but the accounts never came: still missing", () => {
    stored.missing = true;
    expect(renderHook(() => useOpeningBalance()).result.current.missing).toBe(true);
  });
});
