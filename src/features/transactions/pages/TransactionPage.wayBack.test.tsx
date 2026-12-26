import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../../i18n";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import { TransactionsPage } from "./TransactionPage";
import type { Transaction } from "../../../shared/types/IndexTypes";

// A record's window gives way to the edit form or the «are you sure». Cancelled there, the record is shown again; done,
// neither window is left.

const mocks = vi.hoisted(() => ({ transactions: [] as Transaction[], remove: vi.fn() }));
vi.mock("react-toastify", async (original) => ({ ...(await original<typeof import("react-toastify")>()), toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../../firebase/firestore", () => ({ getDebts: async () => [], getDebtPayments: async () => [] }));
vi.mock("../hooks/useTransactions", () => ({
  useTransactions: () => ({ data: mocks.transactions, isLoading: false, isError: false }),
  useCategories: () => ({ data: [{ id: "food", name: "Groceries", icon: "🛒", type: "expense", isDefault: true, userId: null }], isLoading: false, isError: false }),
  useCreateTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTransaction: () => ({ mutate: mocks.remove, mutateAsync: async (row: unknown) => mocks.remove(row), isPending: false }),
}));
vi.mock("../hooks/useTransfers", () => ({ useDeleteTransfer: () => ({ mutateAsync: vi.fn() }), useSaveTransfer: () => ({ mutate: vi.fn() }) }));
vi.mock("../hooks/usePayees", () => ({ usePayees: () => ({ payees: [], isReady: true, add: vi.fn(), rename: vi.fn(), remove: vi.fn() }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], checkIns: [], setCheckIns: vi.fn() }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }) }));
vi.mock("../../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: "" }) }));
vi.mock("../components/TransactionCalendar", () => ({ TransactionCalendar: () => null, MobileCalendar: () => null }));
vi.mock("../components/AddTransactionModal", () => ({ default: () => null }));
vi.mock("../components/EditTransactionModal", () => ({
  default: ({ transaction, onClose }: { transaction: Transaction; onClose: () => void }) => (
    <div>
      <p>editing {transaction.description}</p>
      <button onClick={onClose}>give up</button>
      <button
        onClick={() => {
          celebrateSave({ kind: "edit", collection: "transactions", id: transaction.id });
          onClose();
        }}
      >
        save it
      </button>
    </div>
  ),
}));

const today = new Date();
const row = (id: string, description: string): Transaction => ({ id, userId: "u1", amount: 10, type: "expense", categoryId: "food", date: today, description, createdAt: today, updatedAt: today }) as Transaction;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  mocks.remove.mockReset();
  mocks.transactions = [row("t1", "Bread"), row("t2", "Milk")];
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TransactionsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
});

const openRecord = async (name: string) => {
  await userEvent.click(within(screen.getAllByRole("row").find((r) => within(r).queryByText(name))!).getByText(name));
  return recordWindow(name);
};
/** The record's own window: the one with both «Delete» and «Edit». */
const recordWindow = (name: string) =>
  waitFor(() => {
    const shown = screen.getAllByRole("dialog").find((d) => within(d).queryByRole("button", { name: "Edit" }));
    expect(within(shown!).getAllByText(name).length).toBeGreaterThan(0);
    return shown!;
  });
const question = () => screen.findByText("Delete transaction").then((title) => title.closest<HTMLElement>("[role=dialog]")!);

describe("cancelled in the second window, the record comes back", () => {
  it("«Cancel» and the × of the delete question", async () => {
    for (const way of ["Cancel", "Close"]) {
      await userEvent.click(within(await openRecord("Bread")).getByRole("button", { name: "Delete" }));
      await userEvent.click(within(await question()).getByRole("button", { name: way }));
      const back = await recordWindow("Bread");
      await userEvent.click(within(back).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("the edit form", async () => {
    await userEvent.click(within(await openRecord("Milk")).getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByText("give up"));
    await recordWindow("Milk");
  });
});

/** The next question, asked from the row, closes to the page: nothing of the one before is left waiting. */
const cancelFromTheRow = async (name: string) => {
  await userEvent.click(within(screen.getAllByRole("row").find((r) => within(r).queryByText(name))!).getByTitle("Delete"));
  await userEvent.click(within(await question()).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

describe("done, or never opened from a record: nothing comes back", () => {
  it("deleted", async () => {
    await userEvent.click(within(await openRecord("Bread")).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(await question()).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    await cancelFromTheRow("Milk");
  });

  it("saved", async () => {
    await userEvent.click(within(await openRecord("Milk")).getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByText("save it"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await cancelFromTheRow("Bread");
  });
});
