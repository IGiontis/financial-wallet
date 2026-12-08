import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import { StatementPage } from "./StatementPage";
import type { Transaction } from "../../shared/types/IndexTypes";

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
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (v: number) => `€${v.toFixed(2)}` }) }));

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;

const open = (at: string) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/statement" element={<StatementPage />} />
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
});
