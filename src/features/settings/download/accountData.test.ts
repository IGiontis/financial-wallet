// @vitest-environment node
import { expect, it, vi } from "vitest";
import { OWNED_COLLECTIONS } from "../../../firebase/ownedCollections";
import { accountData } from "./accountData";

const lists = vi.hoisted(() => {
  const list = (name: string) => vi.fn(async (userId: string) => [{ id: `${name}-1`, userId }] as object[]);
  return {
    data: {
      getUser: vi.fn(async () => ({ email: "someone@example.com" })),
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

it("holds every collection the account deletion deletes, each under its own name, and the profile", async () => {
  const data = (await accountData("u1")) as unknown as Record<string, unknown>;
  // `budgets`: old documents nothing reads; the limits are in the profile's workspace.
  for (const name of OWNED_COLLECTIONS.filter((c) => c !== "budgets")) expect(data[name], name).toEqual([{ id: `${name}-1`, userId: "u1" }]);
  expect(data.profile).toEqual({ email: "someone@example.com" });
});

it("gives nothing at all when one list cannot be read", async () => {
  lists.data.getDebts.mockRejectedValueOnce(new Error("no answer"));
  await expect(accountData("u1")).rejects.toThrow("no answer");
});
