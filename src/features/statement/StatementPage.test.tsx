import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import { StatementPage } from "./StatementPage";
import type { Business, BusinessEntry, Transaction } from "../../shared/types/IndexTypes";

// R17 (owner's «Α», 2026-12-08): the statement is a page, its period a run of
// months inside one year, kept in the address as months only.

const NOW = new Date(2026, 11, 8, 12);
let n = 0;
const tx = (type: "income" | "expense", amount: number, date: Date): Transaction =>
  ({ id: `t${++n}`, userId: "u", type, amount, categoryId: type === "income" ? "pay" : "food", description: "", date, createdAt: date, updatedAt: date }) as Transaction;

// Jan–Apr: in 1,000 + 500 = 1,500; out 200 + 300 = 500. May (outside): in 9,000, out 50.
const rows = [tx("income", 1000, new Date(2026, 0, 30)), tx("expense", 200, new Date(2026, 1, 3)), tx("income", 500, new Date(2026, 3, 30, 20)), tx("expense", 300, new Date(2026, 2, 15)), tx("income", 9000, new Date(2026, 4, 1)), tx("expense", 50, new Date(2026, 4, 2))];

vi.mock("../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: rows }),
  useCategories: () => ({ data: [{ id: "pay", name: "Salary", icon: "💼", type: "income" }, { id: "food", name: "Groceries", icon: "🛒", type: "expense" }] }),
}));
// The business side (owner's «Α», 2026-12-11). October: the pharmacy takes in 100 and pays 40;
// November: the market takes in 50 and pays 5. Both: 150 in, 45 out, +105 over two days.
const business = vi.hoisted(() => ({ access: "off" as "on" | "off" | "unknown" }));
const BUSINESSES: Business[] = [
  { id: "b-ph", name: "Pharmacy", incomeLines: [{ id: "till", name: "Till" }], expenseLines: [{ id: "stock", name: "Stock" }] },
  { id: "b-mk", name: "Market", incomeLines: [{ id: "sales", name: "Sales" }], expenseLines: [{ id: "stall", name: "Stall" }] },
];
const closing = (businessId: string, date: Date, income: [string, number], expense: [string, number]) =>
  ({ id: `c-${businessId}-${date.getMonth()}`, userId: "u", businessId, date, incomes: [{ lineId: income[0], amount: income[1] }], expenses: [{ lineId: expense[0], amount: expense[1] }], lineIds: [income[0], expense[0]], createdAt: date, updatedAt: date }) as unknown as BusinessEntry;
const ENTRIES = [closing("b-ph", new Date(2026, 9, 5), ["till", 100], ["stock", 40]), closing("b-mk", new Date(2026, 10, 7), ["sales", 50], ["stall", 5])];
vi.mock("../business/useBusiness", () => ({ useBusinessEntries: () => ({ data: ENTRIES }), useBusinesses: () => [BUSINESSES, () => undefined] }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useAccessState: () => business.access }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceMissing: () => false }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (v: number) => `€${v.toFixed(2)}` }) }));

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;

const open = (at: string) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/statement" element={<StatementPage />} />
        <Route path="/statement/business" element={<StatementPage kind="business" />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());

describe("the statement page", () => {
  it("reads Jan – Apr from the address and counts only those months", () => {
    open("/statement?from=2026-01&to=2026-04");
    expect(screen.getByText(/Jan – Apr 2026/, { selector: "p" })).toBeInTheDocument();
    // In 1,000 + 500, out 200 + 300 — May's 9,000 and 50 left out. Net +1,000.
    expect(screen.getAllByText("€1500.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€500.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("+€1000.00").length).toBeGreaterThan(0);
    expect(screen.queryByText("€9000.00")).toBeNull();
  });

  it("with no period asked: this year whole", () => {
    open("/statement");
    // 1,500 + 9,000 in; 500 + 50 out.
    expect(screen.getAllByText("€10500.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€550.00").length).toBeGreaterThan(0);
  });

  it("two taps on the months make the run, written back into the address", async () => {
    open("/statement");
    await userEvent.click(screen.getByRole("button", { name: "Feb" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/statement?from=2026-02&to=2026-02");
    expect(screen.getByText(/tap the last month/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "May" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/statement?from=2026-02&to=2026-05");
    expect(screen.getByRole("button", { name: "Mar" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Jun" })).toHaveAttribute("aria-pressed", "false");
  });

  it("«‹ Back» goes to Settings › Data, that tab open", () => {
    open("/statement?from=2026-01&to=2026-04");
    expect(screen.getByRole("link", { name: /Back/ })).toHaveAttribute("href", "/settings/data");
  });

  it("months still to come cannot be tapped", () => {
    vi.setSystemTime(new Date(2026, 2, 10, 12)); // 10 March
    open("/statement");
    expect(screen.getByRole("button", { name: "Mar" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Apr" })).toBeDisabled();
    vi.setSystemTime(NOW);
  });

  // R67: the page reads the app's one day (`useToday`); left open overnight it
  // kept the day it was opened on, and the new month stayed out of reach.
  it("left open overnight into April, April can be tapped", () => {
    vi.setSystemTime(new Date(2026, 2, 31, 23)); // 31 March, late
    open("/statement");
    expect(screen.getByRole("button", { name: "Apr" })).toBeDisabled();
    act(() => {
      vi.setSystemTime(new Date(2026, 3, 1, 8)); // 1 April, the next morning
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByRole("button", { name: "Apr" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "May" })).toBeDisabled();
    vi.setSystemTime(NOW);
  });
});

describe("the business side", () => {
  afterAll(() => {
    business.access = "off";
  });

  it("has no tabs for an account without «Δουλειά», and its address goes to the personal one", () => {
    business.access = "off";
    open("/statement/business?from=2026-10&to=2026-11");
    expect(screen.queryByRole("link", { name: "Business" })).toBeNull();
    expect(screen.getByTestId("where")).toHaveTextContent("/statement?from=2026-10&to=2026-11");
  });

  it("with it on: two tabs, each keeping the period", () => {
    business.access = "on";
    open("/statement?from=2026-10&to=2026-11");
    expect(screen.getByRole("link", { name: "Personal" })).toHaveAttribute("href", "/statement?from=2026-10&to=2026-11");
    expect(screen.getByRole("link", { name: "Business" })).toHaveAttribute("href", "/statement/business?from=2026-10&to=2026-11");
  });

  it("adds up every business: turnover, expenses, profit and the days closed", () => {
    business.access = "on";
    open("/statement/business?from=2026-10&to=2026-11");
    expect(screen.getByText(/Business statement — All businesses · Oct – Nov 2026/, { selector: "p" })).toBeInTheDocument();
    // By hand: 100 + 50 = 150 in; 40 + 5 = 45 out; +105.
    expect(screen.getAllByText("€150.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€45.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("+€105.00").length).toBeGreaterThan(0);
    // With more than one business, each line says whose it is.
    expect(screen.getByText("Till · Pharmacy")).toBeInTheDocument();
    // Two months: the month table, October +60 and November +45, adding back to +105.
    expect(screen.getByText("+€60.00")).toBeInTheDocument();
    expect(screen.getByText("+€45.00")).toBeInTheDocument();
  });

  it("one business, picked in the address: only its closings", () => {
    business.access = "on";
    open("/statement/business?from=2026-10&to=2026-11&business=b-ph");
    expect(screen.getByText(/Business statement — Pharmacy · Oct – Nov 2026/, { selector: "p" })).toBeInTheDocument();
    // 100 in, 40 out, +60; the market's 50 left out.
    expect(screen.getAllByText("€100.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("+€60.00").length).toBeGreaterThan(0);
    expect(screen.queryByText("€50.00")).toBeNull();
    expect(screen.getByText("Till")).toBeInTheDocument();
  });

  it("a period with no closing says so", () => {
    business.access = "on";
    open("/statement/business?from=2026-01&to=2026-03");
    expect(screen.getByText("No day was closed in this period.")).toBeInTheDocument();
  });
});
