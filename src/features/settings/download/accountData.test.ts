// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OWNED_COLLECTIONS } from "../../../firebase/ownedCollections";
import { accountData, accountDataFile, localStamp } from "./accountData";

const lists = vi.hoisted(() => {
  const list = (name: string) => vi.fn(async (userId: string) => [{ id: `${name}-1`, userId }] as object[]);
  return {
    data: {
      getUser: vi.fn(async (): Promise<object | null> => null),
      getTransactions: list("transactions"),
      getCategories: list("categories"),
      getBills: list("bills"),
      getBillPayments: list("billPayments"),
      getInvestmentGoals: list("investmentGoals"),
      getAllContributions: list("investmentContributions"),
      getDebts: list("debts"),
      getDebtPayments: list("debtPayments"),
    },
    getBusinessEntries: list("businessEntries"),
  };
});
vi.mock("../../../firebase/firestore", () => lists.data);
vi.mock("../../../firebase/business", () => ({ getBusinessEntries: lists.getBusinessEntries }));

beforeEach(() => {
  lists.data.getUser.mockResolvedValue({
    email: "someone@example.com",
    workspace: { "money-accounts": [{ id: "a", name: "Alpha" }] },
    createdAt: { toDate: () => new Date(2026, 8, 1, 9, 5, 7) },
    syncDeletes: { x: 1 },
    syncResetAt: { toDate: () => new Date() },
  });
});

describe("accountData", () => {
  it("holds every collection the account deletion deletes, each under its own name", async () => {
    const data = await accountData("u1");
    // `budgets`: old documents nothing reads; the limits are in the profile's workspace.
    for (const name of OWNED_COLLECTIONS.filter((c) => c !== "budgets")) expect(data[name], name).toEqual([{ id: `${name}-1`, userId: "u1" }]);
  });

  it("keeps the profile with its workspace, without the sync's own marks", async () => {
    const { profile } = (await accountData("u1")) as { profile: Record<string, unknown> };
    expect(Object.keys(profile)).toEqual(["email", "workspace", "createdAt"]);
    expect(profile.workspace).toEqual({ "money-accounts": [{ id: "a", name: "Alpha" }] });
    expect(profile.createdAt).toMatch(/^2026-09-01T09:05:07[+-]\d\d:\d\d$/);
  });

  it("says a day as the reader's own day, and the same moment when read back", async () => {
    const day = new Date(2026, 11, 18);
    lists.data.getTransactions.mockResolvedValueOnce([{ id: "t", date: day, amount: 0.1, metadata: { at: [day] } }]);
    const { transactions } = JSON.parse(await new Response(await accountDataFile("u1")).text());
    expect(transactions[0].date).toMatch(/^2026-12-18T00:00:00/);
    expect(new Date(transactions[0].date).getTime()).toBe(day.getTime());
    expect(transactions[0].metadata.at[0]).toBe(transactions[0].date);
    expect(transactions[0].amount).toBe(0.1);
    expect(localStamp(new Date(NaN))).toBeNull();
  });

  it("makes no file at all when one list cannot be read", async () => {
    lists.data.getDebts.mockRejectedValueOnce(new Error("no answer"));
    await expect(accountDataFile("u1")).rejects.toThrow("no answer");
  });
});
