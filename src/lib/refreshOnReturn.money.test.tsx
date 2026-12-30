import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// The Transactions page left open here while the phone writes: back in the app its totals are the account's. The app's own page,
// hooks and data layer over `test/queuedServer.ts`; every total is added up again from what the server holds, in cents.

const seen = vi.hoisted(() => ({ totals: 0, reads: [] as string[] }));
vi.mock("../firebase/firestoreApi", async () => {
  const { api } = (await import("../test/queuedServer")).fs;
  return {
    ...api,
    getDocs: (q: Parameters<typeof api.getDocs>[0]) => {
      seen.reads.push(q.name);
      return api.getDocs(q);
    },
  };
});
vi.mock("../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("./localStore", async () => (await import("../test/queuedServer")).fs.localStore);
vi.mock("../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../shared/hooks/useHasAccess", () => ({ useHasAccess: () => true }));
vi.mock("../features/transactions/filterTotals", async (original) => {
  const real = await original<typeof import("../features/transactions/filterTotals")>();
  return { ...real, computeFilterTotals: (rows: Parameters<typeof real.computeFilterTotals>[0]) => (seen.totals++, real.computeFilterTotals(rows)) };
});

import i18n from "../i18n";
import { TransactionsPage } from "../features/transactions/pages/TransactionPage";
import { allLanded, endOfTest, settle, startOfTest, wrapper } from "../test/queuedApp";
import { fs, type Data } from "../test/queuedServer";
import { RETURN_GAP_MS } from "./refreshOnReturn";

const day = (d: number) => new Date(2027, 0, d);
const mine = { userId: "u1", createdAt: day(1), updatedAt: day(1) };
const spent = (description: string, amount: number, d: number): Data => ({ ...mine, type: "expense", categoryId: "food", description, amount, date: day(d) });
const SEED: Record<string, Data> = {
  "users/u1": { id: "u1", currency: "EUR", locale: "en" },
  "categories/food": { ...mine, name: "Food", type: "expense", icon: "🥖", isDefault: false },
  "transactions/bread": spent("Bread", 12.3, 3),
  "transactions/shoes": spent("Shoes", 45.15, 5),
  "transactions/fuel": spent("Fuel", 30.4, 6),
  "transactions/pay": { ...mine, type: "income", categoryId: "food", description: "Pay", amount: 1000, date: day(1) },
  // Neither earned nor spent: a transfer's halves and a deposit into a goal.
  "transactions/out": { ...spent("Move", 200, 7), transferId: "m", transferPart: "out", accountId: "a" },
  "transactions/in": { ...spent("Move", 200, 7), type: "income", transferId: "m", transferPart: "in", accountId: "b" },
  "transactions/trip": { ...spent("Trip", 80, 8), isGoalTransaction: true, contributionType: "deposit", goalId: "g" },
};

/** What the server holds, added up apart from the app: the plain records only, in cents. */
const onServer = (type: string) => {
  let cents = 0;
  for (const [path, tx] of fs.state.server) if (path.startsWith("transactions/") && tx.type === type && !tx.transferId && !tx.isGoalTransaction) cents += Math.round((tx.amount as number) * 100);
  return cents / 100;
};
const euros = (n: number) => new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format(n);

const openPage = async () => {
  const { container } = render(<TransactionsPage />, { wrapper: ({ children }) => <MemoryRouter>{wrapper({ children })}</MemoryRouter> });
  const bar = () => container.querySelector("[class*=summaryBar]")?.textContent ?? "";
  await waitFor(() => expect(bar()).toContain(euros(onServer("expense"))));
  await allLanded();
  Object.assign(seen, { totals: 0, reads: [] });
  return bar;
};
const comeBack = async (after = RETURN_GAP_MS) => {
  vi.setSystemTime(new Date(Date.now() + after));
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  // The asking starts a moment after the event; only then is there something to wait for.
  await settle();
  await allLanded();
};

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => startOfTest(SEED));
afterEach(() => {
  endOfTest();
  localStorage.clear();
});

describe("the totals of a page left open", () => {
  it("are the account's again on a return, after the phone added, corrected and deleted", async () => {
    const bar = await openPage();
    // 12.30 + 45.15 + 30.40.
    expect(bar()).toContain("€87.85");

    fs.elsewhere({ "transactions/milk": spent("Milk", 7.55, 9), "transactions/shoes": { amount: 40.1 }, "transactions/fuel": null, "transactions/gift": { ...spent("Gift", 60, 10), type: "income" } });
    await comeBack();
    // 87.85 + 7.55 − 5.05 − 30.40, and 1,000 + 60.
    expect(bar()).toContain("€59.95");
    expect(bar()).toContain("€1,060.00");
    expect(bar()).toContain(euros(onServer("expense")));
    expect(bar()).toContain(euros(onServer("income")));
    expect(bar()).toContain(`+${euros(onServer("income") - onServer("expense"))}`);
    expect(seen.totals).toBeGreaterThan(0);
  });

  it("nothing changed: the server is asked, and no total is worked out again", async () => {
    const bar = await openPage();
    const before = bar();
    await comeBack();
    expect(seen.reads).toContain("transactions");
    expect(seen.totals).toBe(0);
    expect(bar()).toBe(before);
  });

  it("within two minutes of the last return nothing is asked, and the next one brings it", async () => {
    const bar = await openPage();
    await comeBack();
    seen.reads = [];
    fs.elsewhere({ "transactions/milk": spent("Milk", 7.55, 9) });
    await comeBack(RETURN_GAP_MS - 1000);
    expect(seen.reads).toEqual([]);
    expect(bar()).toContain("€87.85");
    await comeBack(1000);
    expect(bar()).toContain("€95.40");
    expect(bar()).toContain(euros(onServer("expense")));
  });
});
