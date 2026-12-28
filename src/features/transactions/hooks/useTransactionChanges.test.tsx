import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { useTransactionChanges } from "./useTransactionChanges";

// The Transactions page and a goal's paid part both change and delete a record through this: same write, same words.

const writes = vi.hoisted(() => ({ update: vi.fn(), remove: vi.fn() }));
const said = vi.hoisted(() => ({ error: vi.fn(), deleted: vi.fn() }));
vi.mock("./useTransactions", () => ({
  useUpdateTransaction: () => ({ mutate: writes.update, mutateAsync: writes.update }),
  useDeleteTransaction: () => ({ mutate: writes.remove, mutateAsync: writes.remove }),
}));
vi.mock("react-toastify", async (original) => ({ ...(await original<typeof import("react-toastify")>()), toast: { error: said.error } }));
vi.mock("../../../shared/feedback/toastDeleted", () => ({ toastDeleted: said.deleted }));

const day = new Date(2026, 11, 27);
const bill = { id: "t1", userId: "u1", amount: 40, type: "expense", categoryId: "home", date: day, description: "Power", billId: "b1", createdAt: day, updatedAt: day } as Transaction;

beforeAll(async () => void (await i18n.changeLanguage("en")));
beforeEach(() => {
  for (const spy of [writes.update, writes.remove, said.error, said.deleted]) spy.mockReset();
  writes.update.mockResolvedValue(undefined);
  writes.remove.mockResolvedValue(undefined);
});

describe("useTransactionChanges", () => {
  it("sends a change once, under its record's id", async () => {
    const { result } = renderHook(() => useTransactionChanges());
    await act(async () => void result.current.update("t1", { amount: 45 }));
    expect(writes.update).toHaveBeenCalledTimes(1);
    expect(writes.update.mock.calls[0][0]).toEqual({ transactionId: "t1", data: { amount: 45 } });
    expect(said.error).not.toHaveBeenCalled();
  });

  it("deletes with the whole row, so a bill's payment goes too, then closes and says so", async () => {
    const close = vi.fn();
    const { result } = renderHook(() => useTransactionChanges());
    await act(async () => void result.current.remove(bill, close));
    expect(writes.remove.mock.calls[0][0]).toBe(bill);
    await waitFor(() => expect(said.deleted).toHaveBeenCalledExactlyOnceWith(i18n.t("transactions.deleteSuccess")));
    expect(close).toHaveBeenCalled();
    expect(said.error).not.toHaveBeenCalled();
  });

  it("a delete that is refused says it failed, never that it went", async () => {
    writes.remove.mockRejectedValue(new Error("refused"));
    const { result } = renderHook(() => useTransactionChanges());
    await act(async () => void (await Promise.resolve(result.current.remove(bill, vi.fn())).catch(() => undefined)));
    await waitFor(() => expect(said.error).toHaveBeenCalledExactlyOnceWith(i18n.t("transactions.deleteFailed")));
    expect(said.deleted).not.toHaveBeenCalled();
  });
});
