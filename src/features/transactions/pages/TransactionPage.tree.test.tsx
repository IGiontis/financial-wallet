import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../../i18n";
import { TransactionsPage } from "./TransactionPage";
import type { Transaction } from "../../../shared/types/IndexTypes";

// «Συναλλαγές» → «Δέντρο»: the order every tree of days follows. December 2026, with today the 30th.

const mocks = vi.hoisted(() => ({ transactions: [] as Transaction[] }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../../firebase/firestore", () => ({ getDebts: async () => [], getDebtPayments: async () => [] }));
vi.mock("../hooks/useTransactions", () => ({
  useTransactions: () => ({ data: mocks.transactions, isLoading: false, isError: false }),
  useCategories: () => ({ data: [{ id: "food", name: "Groceries", icon: "🛒", type: "expense", isDefault: true, userId: null }], isLoading: false, isError: false }),
  useCreateTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTransaction: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../hooks/useTransfers", () => ({ useDeleteTransfer: () => ({ mutateAsync: vi.fn() }), useSaveTransfer: () => ({ mutate: vi.fn() }) }));
vi.mock("../hooks/usePayees", () => ({ usePayees: () => ({ payees: [], isReady: true, add: vi.fn(), rename: vi.fn(), remove: vi.fn() }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], checkIns: [], setCheckIns: vi.fn() }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }) }));
vi.mock("../../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: "" }) }));
vi.mock("../components/TransactionCalendar", () => ({ TransactionCalendar: () => null, MobileCalendar: () => null }));
vi.mock("../components/AddTransactionModal", () => ({ default: () => null }));

const row = (description: string, day: number, writtenAt: number): Transaction => {
  const written = new Date(2026, 11, day, writtenAt);
  return { id: description, userId: "u1", amount: 10, type: "expense", categoryId: "food", date: new Date(2026, 11, day), description, createdAt: written, updatedAt: written } as Transaction;
};

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 30, 12));
  localStorage.setItem("transactions-view", JSON.stringify("tree"));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it("the last day is on top, and in a day what was written last", () => {
  mocks.transactions = [row("Rent", 1, 9), row("Bread", 30, 9), row("Taxi", 12, 9), row("Milk", 30, 11)];
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const tree = screen.getByRole("list", { name: "Tree" });
  expect([...tree.querySelectorAll("button")].map((leaf) => leaf.textContent!.match(/Rent|Bread|Taxi|Milk/)![0])).toEqual(["Milk", "Bread", "Taxi", "Rent"]);
  expect(tree.firstElementChild).toHaveTextContent("Today");
});
