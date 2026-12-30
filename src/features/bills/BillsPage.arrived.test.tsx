import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import BillsPage from "./BillsPage";
import TransactionViewModal from "../transactions/components/TransactionsViewModal";
import { billKeys } from "./billCache";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment, BillWithStatus, Transaction } from "../../shared/types/IndexTypes";

// From a payment's details to the bill it paid: «Λογαριασμοί» opens on that bill.

const NOW = new Date(2026, 10, 15, 10);
const PAID = new Date(2026, 10, 10);
const page = vi.hoisted(() => ({ bills: [] as BillWithStatus[], idle: () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false }) }));

vi.mock("../../firebase/firestore", () => ({}));
vi.mock("../layout/SectionTabs", () => ({ SectionTabs: () => null }));
vi.mock("./useBills", () => ({
  useBills: () => ({ data: page.bills, isLoading: false, isError: false }),
  useCreateBill: () => page.idle(),
  useUpdateBill: () => page.idle(),
  useDeleteBill: () => page.idle(),
  useMarkBillPaid: () => page.idle(),
  useUnmarkBillPaid: () => page.idle(),
  useUpdateBillPayment: () => page.idle(),
  useSettleOverdue: () => page.idle(),
  useClearBill: () => page.idle(),
}));
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }), useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }), useTransactions: () => ({ data: [] }) }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], latest: undefined, transactions: [] }) }));
vi.mock("../incomes/useSalaryIncome", () => ({ useSalaryIncome: () => ({ monthly: 0, thisMonth: undefined, isLoading: false }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

const make = (id: string, name: string, over: Partial<Bill> = {}, payments: BillPayment[] = []) =>
  computeBillStatus({ id, name, userId: "u1", categoryId: "c1", amount: 400, frequency: "monthly", dueDay: 10, isActive: true, anchorDate: new Date(2026, 0, 1), createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), ...over } as Bill, payments, NOW);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
  page.bills = [
    make("rent", "Rent"),
    // Paused since: still the bill this payment paid.
    make("gym", "Gym", { isActive: false }, [{ id: "p", userId: "u1", billId: "gym", periodKey: "2026-11", amount: 30, paidDate: PAID, transactionId: "t", createdAt: PAID } as BillPayment]),
  ];
});
afterAll(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const paid = { id: "t", userId: "u1", amount: 30, type: "expense", categoryId: "c1", description: "Gym", billId: "gym", date: PAID, createdAt: PAID, updatedAt: PAID } as Transaction;

function open(entry: { pathname: string; state?: unknown } = { pathname: "/transactions" }) {
  const client = new QueryClient();
  client.setQueryData(billKeys.all(""), page.bills);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/transactions" element={<TransactionViewModal transaction={paid} categories={[]} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={() => {}} />} />
          <Route path="/bills" element={<BillsPage view="overview" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the bill a payment asked for", () => {
  it("opens its details, with that payment in its history, and closes to the page", async () => {
    open();
    await userEvent.click(screen.getByRole("link", { name: /Bill: Gym.*For Nov 2026/ }));

    const details = within(await screen.findByRole("dialog"));
    expect(details.getByText("Gym")).toBeInTheDocument();
    expect(details.queryByText("Rent")).toBeNull();
    expect(details.getByText("Payment history")).toBeInTheDocument();
    expect(document.querySelector("[id^=payment-]")).toHaveTextContent("€30.00");

    await userEvent.click(details.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("what is asked from its window and cancelled brings it back", async () => {
    open({ pathname: "/bills", state: { bill: "gym" } });
    /** The bill's window: the one with its payment history. */
    const shown = () => screen.queryAllByRole("dialog").find((d) => within(d).queryByText("Payment history"));
    const details = () => waitFor(() => { expect(shown()).toBeTruthy(); return shown()!; });
    for (const ask of ["Delete", "Edit"]) {
      await userEvent.click(within(await details()).getByRole("button", { name: "Actions" }));
      await userEvent.click(within(await screen.findByRole("group", { name: "Actions" })).getByRole("button", { name: new RegExp(`^${ask}`) }));
      await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      // Back where it was pressed: on the actions, the bill one step behind them.
      const back = (await screen.findByRole("group", { name: "Actions" })).closest("[role=dialog]") as HTMLElement;
      await userEvent.click(within(back).getByRole("button", { name: "Back" }));
    }
    await details();
  });

  it("a month pressed to be paid and cancelled comes back to its payments", async () => {
    open({ pathname: "/bills", state: { bill: "gym" } });
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Actions" }));
    await userEvent.click(screen.getByRole("button", { name: "Payments" }));
    await userEvent.click(screen.getAllByRole("button", { name: / — (due now|overdue|not yet due) — / })[0]);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByTitle("Correct this payment")).toHaveTextContent("€30.00");
  });

  it("deleted meanwhile: the page as always, nothing over it", async () => {
    open({ pathname: "/bills", state: { bill: "gone" } });
    expect((await screen.findAllByText(/Rent/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
