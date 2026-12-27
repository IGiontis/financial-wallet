import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { AnalyticsPage } from "./AnalyticsPage";
import type { Transaction } from "../../../shared/types/IndexTypes";

// The page by its tabs: what each holds, and the records a category's bar opens on. September 2026, worked by hand:
//   Pay 2,000 · Rent 400 (2nd, a Wednesday) · Market 60 (5th) and 40 (12th, both Saturdays) · Fuel 350 (12th) = 850 spent.

const tx = (description: string, amount: number, day: number, categoryId: string, type = "expense"): Transaction => {
  const date = new Date(2026, 8, day);
  return { id: `${description}-${day}`, userId: "u", type, categoryId, amount, description, date, createdAt: date, updatedAt: date } as Transaction;
};
const SPENT = [tx("Rent", 400, 2, "home"), tx("Market", 60, 5, "food"), tx("Market", 40, 12, "food"), tx("Fuel", 350, 12, "car")];
const data = vi.hoisted(() => ({ transactions: [] as Transaction[] }));

vi.mock("../../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: data.transactions, isLoading: false, isSuccess: true }),
  useCategories: () => ({
    data: [
      { id: "home", name: "Home sweet", type: "expense", icon: "🏠" },
      { id: "food", name: "Groceries shop", type: "expense", icon: "🛒" },
      { id: "car", name: "My car", type: "expense", icon: "🚗" },
    ],
  }),
}));
vi.mock("../useFixedMonth", () => ({ useFixedMonth: () => ({ income: 0, bills: 0 }) }));
vi.mock("../../../shared/hooks/useNarrowScreen", () => ({ useNarrowScreen: () => false }));
vi.mock("../components/IncomesBillsCard", () => ({ IncomesBillsCard: () => <h2>Incomes and bills</h2> }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", format: (v: number) => `€${v.toFixed(2)}` }) }));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 8, 30, 12));
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("analytics-range", JSON.stringify("1m"));
  data.transactions = [tx("Pay", 2000, 1, "salary", "income"), ...SPENT];
});

const open = (tab?: string) => render(<MemoryRouter initialEntries={[`/analytics${tab ? `?tab=${tab}` : ""}`]}><AnalyticsPage /></MemoryRouter>);
const cards = () => within(screen.getByRole("tabpanel")).getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const euros = (text: string | null) => Number(text?.match(/€(\d+\.\d{2})/)?.[1]);

describe("Statistics by its tabs", () => {
  it.each([
    [undefined, ["At a glance", "Cash flow"]],
    ["expenses", ["Where the month went", "Who you pay most", "Your payments", "How a category went", "Spending by weekday", "This month's pace"]],
    ["income", ["How steady it is", "Where it comes from"]],
    ["flow", ["Incomes and bills", "In and out, one category"]],
  ])("%s", (tab, titles) => {
    open(tab);
    expect(cards()).toEqual(titles);
  });

  it("a tab is pressed, and the period stays for all of them", async () => {
    open();
    await userEvent.click(screen.getByRole("tab", { name: "Income" }));
    expect(cards()).toEqual(["How steady it is", "Where it comes from"]);
    expect(screen.getByRole("button", { name: "1 month" })).toHaveAttribute("aria-pressed", "true");
  });

  it("no income in the period: it says so, in place of empty charts", () => {
    data.transactions = SPENT;
    open("income");
    expect(screen.getByText("No income in this period.")).toBeInTheDocument();
    expect(within(screen.getByRole("tabpanel")).queryByRole("heading")).toBeNull();
  });
});

describe("where the income comes from", () => {
  it("the card shows the five largest; the detail shows them all, and they come to the total", async () => {
    data.transactions = [900, 800, 700, 60, 50, 40, 30].map((amount, i) => tx(`Source ${i}`, amount, i + 1, "salary", "income"));
    open("income");
    const card = screen.getByText("Where it comes from").closest("section")!;
    expect(within(card).getAllByText(/^Source/)).toHaveLength(5);
    await userEvent.click(within(card).getByRole("button"));
    const rows = within(screen.getByRole("dialog")).getAllByRole("row").slice(1).map((row) => euros(row.textContent));
    const total = rows.pop();
    expect(rows).toHaveLength(7);
    expect(rows.reduce((sum, n) => sum + n, 0)).toBe(2580);
    expect(total).toBe(2580);
  });
});

describe("at a glance", () => {
  const figure = (label: string) => [...screen.getByText(label).nextElementSibling!.children].map((el) => el.textContent);

  it("a day on average, the dearest day, the weekday and the category with the most", () => {
    open();
    // 850 over September's thirty days; the 12th 40 + 350 = 390, under the 2nd's 400; Saturdays 60 + 390 = 450, over Wednesday's 400.
    expect(figure("Per day")).toEqual(["€28.33", "on average"]);
    expect(figure("Dearest day")).toEqual(["2 Sep 2026", "€400.00"]);
    expect(figure("Weekday with the most")).toEqual(["Saturday", "€450.00"]);
    expect(figure("Category with the most")).toEqual(["Home sweet", "€400.00 · 47%"]);
  });

  it("nothing spent: the card says there is nothing to go on", () => {
    data.transactions = [tx("Pay", 2000, 1, "salary", "income")];
    open();
    expect(screen.getByText("At a glance").closest("section")).toHaveTextContent("Not enough data for this chart yet");
  });
});

describe("a category's bar", () => {
  it("opens on its own records, which come to its figure", async () => {
    open("expenses");
    const bar = screen.getByRole("button", { name: /Groceries shop/ });
    expect(euros(bar.textContent)).toBe(100);
    await userEvent.click(bar);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Groceries shop");
    const rows = within(dialog).getAllByRole("button", { expanded: false }).map((row) => euros(row.textContent));
    expect(rows).toEqual([40, 60]);
    expect(rows.reduce((sum, n) => sum + n, 0)).toBe(100);
  });

  it("above the bars, the income shared out: what was spent and what is left, which make 100", () => {
    open("expenses");
    const card = screen.getByText("Where the month went").closest("section")!;
    // 2,000 in, 850 out.
    expect(card).toHaveTextContent("€2000.00");
    expect([...card.querySelectorAll("dl > div")].map((row) => row.textContent)).toEqual(["Expenses43%", "Left over57%"]);
    expect(screen.queryByRole("button", { name: /Left over/ })).toBeNull();
  });

  it("more out than in: it says how much more, and nothing is left", () => {
    data.transactions = [tx("Pay", 500, 1, "salary", "income"), ...SPENT];
    open("expenses");
    const card = screen.getByText("Where the month went").closest("section")!;
    expect(card).toHaveTextContent("€350.00 more went out than came in");
    expect([...card.querySelectorAll("dl > div")].map((row) => row.textContent)).toEqual(["Expenses100%"]);
  });

  it("«Everything else» opens on all that has no bar of its own", async () => {
    data.transactions = [...SPENT, ...["a", "b", "c", "d", "e"].map((id, i) => tx(`Thing ${id}`, 10 + i, 20, id))];
    open("expenses");
    // Six bars: 400, 350, 100, 14, 13, 12. The rest: 11 + 10.
    const rest = screen.getByRole("button", { name: /Everything else/ });
    expect(euros(rest.textContent)).toBe(21);
    await userEvent.click(rest);
    expect(within(screen.getByRole("dialog")).getAllByRole("button", { expanded: false }).map((row) => euros(row.textContent)).sort()).toEqual([10, 11]);
  });
});
