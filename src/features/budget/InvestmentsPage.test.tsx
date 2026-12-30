import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import InvestmentsPage from "./InvestmentsPage";
import { investmentKeys } from "./useInvestments";
import TransactionViewModal from "../transactions/components/TransactionsViewModal";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../../shared/types/IndexTypes";
import { tileFigure, tileTone } from "../../test/moneyTile";

// From an investment's deposit to the investment: «Επενδύσεις» opens on its moves.

const GOALS = vi.hoisted(() => ({ list: [] as unknown[], moves: [] as unknown[] }));
vi.mock("../../firebase/firestore", () => ({
  getInvestmentGoals: async () => GOALS.list,
  getAllContributions: async () => GOALS.moves,
  getDebts: async () => [],
  getDebtPayments: async () => [],
  getTransactions: async () => [],
  getCategories: async () => [{ id: "travel", name: "Travel", type: "expense", icon: "✈️" }],
}));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], checkIns: [], setCheckIns: vi.fn(), transactions: [], latest: undefined, isLoading: false }) }));

const day = new Date(2026, 5, 2);
const fund: InvestmentGoal = { id: "i1", userId: "u1", name: "Fund", goalType: "open_ended", isActive: true, isCompleted: false, createdAt: day, updatedAt: day };
const monthly: InvestmentGoal = { ...fund, id: "i2", name: "Every month", goalType: "targeted", targetPeriod: "monthly", targetAmount: 50 };
const move = (goalId: string, notes: string): InvestmentContribution => ({ id: `c-${goalId}`, userId: "u1", goalId, amount: 50, contributionType: "deposit", date: day, notes, createdAt: day, updatedAt: day });
const deposit = (goalId: string) =>
  ({ id: "t", userId: "u1", amount: 50, type: "investment", categoryId: "", description: "x", date: day, createdAt: day, updatedAt: day, isInvestmentTransaction: true, contributionType: "deposit", goalId }) as Transaction;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  localStorage.clear();
  GOALS.list = [fund, monthly];
  GOALS.moves = [move("i1", "into the fund"), move("i2", "the month's")];
});

/** The deposit's details, with the goals already on the device, and the page its link opens. */
function open(goalId: string, entry: { pathname: string; search?: string; state?: unknown } = { pathname: "/transactions" }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(investmentKeys.goals("u1"), GOALS.list);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/transactions" element={<TransactionViewModal transaction={deposit(goalId)} categories={[]} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={() => {}} />} />
          <Route path="/investments" element={<InvestmentsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the investment a deposit asked for", () => {
  it.each([
    ["i1", "Fund", "into the fund"],
    // Set aside every month: a goal by its type, listed here and not in «Στόχοι».
    ["i2", "Every month", "the month's"],
  ])("%s opens on its own moves", async (id, name, notes) => {
    open(id);
    await userEvent.click(screen.getByRole("link", { name: "Changed only from Investments" }));
    const moves = (await screen.findByText(`${name} — History`)).closest<HTMLElement>("[role=dialog]")!;
    expect(await within(moves).findByText(notes)).toBeInTheDocument();
  });

  it("deleted meanwhile: the page as always, nothing over it", async () => {
    open("i1", { pathname: "/investments", state: { goal: "gone" } });
    expect((await screen.findAllByText("Every month")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

it("behind on the monthly one, a tile of its own says by how much, on the side of what goes out", async () => {
  open("i1", { pathname: "/investments", search: "?tab=overview" });
  await screen.findByText("Behind", { selector: "[class*=_label_]" });
  // 50 a month and only June's put in: whole fifties, as many as the months since.
  const behind = Number(tileFigure("Behind").replace(/[^\d.]/g, ""));
  expect([behind > 0, behind % 50]).toEqual([true, 0]);
  expect(tileTone("Behind")).toBe("expense");
});

it("the delete question, cancelled, gives the investment's window back", async () => {
  open("i1", { pathname: "/investments", search: "?tab=list" });
  await userEvent.click(await screen.findByRole("button", { name: /^Fund: details/ }));
  const details = () => screen.queryAllByRole("dialog").find((d) => within(d).queryByText("Name, amount, deadline"));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Actions" }));
  await userEvent.click(within(details()!).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(details()).toBeUndefined());
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(details()).toBeTruthy());
});

// «Category» is the goals' own grouping; an investment has none.
describe("how the investments' list is grouped", () => {
  const list = { pathname: "/investments", search: "?tab=list" };

  it.each([
    ["nothing kept", undefined],
    ["«category», kept from before", "category"],
    ["a grouping that is not offered here", "deadline"],
  ])("%s: by kind", async (_, kept) => {
    if (kept) localStorage.setItem("investments:groupBy", JSON.stringify(kept));
    open("i1", list);
    expect(await screen.findByRole("button", { name: /^Group by.*Kind/ })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Recurring · Monthly\s*1/ })).toBeInTheDocument();
    expect(screen.queryByText("No category")).toBeNull();
    expect(screen.queryByRole("button", { name: /What is it for/ })).toBeNull();
  });

  it("by icon it offers the icon, and asks nothing of the ones without", async () => {
    localStorage.setItem("investments:groupBy", JSON.stringify("icon"));
    GOALS.list = [{ ...fund, icon: "📈" }, monthly];
    open("i1", list);
    expect(await screen.findByRole("button", { name: /^No icon\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^📈\s*1/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /What is it for/ })).toBeNull();
  });
});
