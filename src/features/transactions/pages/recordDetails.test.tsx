import { it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../../i18n";
import { LedgerPage } from "./LedgerPage";
import { TransactionsPage } from "./TransactionPage";
import type { Transaction } from "../../../shared/types/IndexTypes";

// A record's details count every record of its name this year, not only the ones on screen — from the list and from the ledger.

const NOW = new Date(2026, 11, 24, 12);
const mocks = vi.hoisted(() => ({ transactions: [] as Transaction[] }));

vi.mock("../../layout/SectionTabs", () => ({ SectionTabs: () => null }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../../firebase/firestore", () => ({ getDebts: vi.fn(async () => []), getDebtPayments: vi.fn(async () => []) }));
vi.mock("../hooks/useTransactions", () => ({
  useTransactions: () => ({ data: mocks.transactions, isLoading: false, isError: false }),
  useCategories: () => ({ data: [{ id: "fuel", name: "Fuel", icon: "⛽", type: "expense" }], isLoading: false, isError: false }),
  useCreateTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTransaction: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../hooks/useTransfers", () => ({ useDeleteTransfer: () => ({ mutate: vi.fn() }), useSaveTransfer: () => ({ mutate: vi.fn() }) }));
vi.mock("../hooks/usePayees", () => ({ usePayees: () => ({ payees: [], isReady: true }) }));
vi.mock("../hooks/useSearchNames", () => ({ useSearchNames: () => new Map() }));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useAccountList: () => [] }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, displayCurrency: "EUR" }) }));
vi.mock("../components/AddTransactionModal", () => ({ default: () => null }));
vi.mock("../components/EditTransactionModal", () => ({ default: () => null }));

const bp = (id: string, amount: number, date: Date) => ({ id, userId: "u1", type: "expense", amount, categoryId: "fuel", description: "BP", date, createdAt: date, updatedAt: date }) as Transaction;
// Today's, one of January (in neither page's first month), one of last year.
mocks.transactions = [bp("now", 49.94, NOW), bp("january", 60.1, new Date(2026, 0, 3)), bp("last-year", 1000, new Date(2025, 11, 31))];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());

it.each([
  ["the list", <TransactionsPage />, true],
  ["the ledger", <LedgerPage />, false],
])("from %s", async (_, page, changes) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
  // The kind's badge wears the tone's readable shade, not the bare colour.
  if (changes) for (const badge of screen.getAllByText("Expense", { selector: "td span" })) expect(badge.style.color).toBe("var(--color-expense-text)");
  await userEvent.click(screen.getAllByRole("button", { name: /BP.*49\.94/ })[0]);

  const details = within(screen.getByRole("dialog"));
  expect(details.getByText("−€49.94")).toBeInTheDocument();
  // By hand: 49.94 + 60.10 = 110.04.
  expect(details.getByText("BP this year").nextElementSibling).toHaveTextContent("2 times, €110.04");
  // The ledger is to look at only.
  expect(!!details.queryByRole("button", { name: /Edit/ })).toBe(changes);
  expect(!!details.queryByRole("button", { name: "Delete" })).toBe(changes);
});
