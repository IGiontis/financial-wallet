import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { BudgetsPage } from "./BudgetsPage";
import { PLANNER_KEYS } from "../plannerPage/plannerInputs";
import type { BudgetLine } from "../plannerPage/plannerUtils";
import type { Category, Transaction } from "../../shared/types/IndexTypes";

// «Προϋπολογισμοί» (R30): the page reads the Planner's limit lines and shows
// one month of them. The figures are worked out again by hand below, and a
// change made here is written to the Planner's own key.

const NOW = new Date(2026, 11, 7, 10);
const data = vi.hoisted(() => ({ transactions: [] as Transaction[], categories: [] as Category[] }));
const settings = vi.hoisted(() => new Map<string, unknown>());

vi.mock("../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: data.transactions, isLoading: false, isError: false, isSuccess: true }),
  useCategories: () => ({ data: data.categories }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR", symbol: "€" }),
}));
vi.mock("../../shared/hooks/useWorkspaceSetting", async () => {
  const { useState } = await import("react");
  return {
    useWorkspace: () => ({ data: Object.fromEntries(settings), isSuccess: true, isLoading: false }),
    useWorkspaceMissing: () => false,
    useWorkspaceSetting: (key: string, initial: unknown) => {
      const [value, setValue] = useState(() => (settings.has(key) ? settings.get(key) : initial));
      const set = (next: unknown) =>
        setValue((previous: unknown) => {
          const resolved = typeof next === "function" ? (next as (p: unknown) => unknown)(previous) : next;
          settings.set(key, resolved);
          return resolved;
        });
      return [value, set];
    },
  };
});

const tx = (categoryId: string, amount: number, date: Date): Transaction =>
  ({ id: `t${Math.random()}`, userId: "u", amount, type: "expense", categoryId, date, description: "x", createdAt: date, updatedAt: date }) as Transaction;
const cat = (id: string, name: string): Category => ({ id, userId: "u", name, type: "expense", icon: "•" }) as Category;

const GROCERIES: BudgetLine = { id: "g", label: "Groceries", amount: 320, kind: "expense", categoryIds: ["super"] };
const FUEL: BudgetLine = { id: "f", label: "Fuel", amount: 160, kind: "expense", categoryIds: ["fuel"] };
const MISC: BudgetLine = { id: "m", label: "Misc", amount: 100, kind: "expense" };

const renderPage = () =>
  render(
    <MemoryRouter>
      <BudgetsPage />
    </MemoryRouter>,
  );

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  settings.clear();
  data.categories = [cat("super", "Supermarket"), cat("fuel", "Fuel")];
  data.transactions = [
    tx("super", 30.5, new Date(2026, 11, 2)),
    tx("super", 15.39, new Date(2026, 11, 5)),
    tx("super", 290, new Date(2026, 10, 10)),
    tx("fuel", 170, new Date(2026, 10, 25)),
  ];
});

describe("the budgets page", () => {
  it("invites a first limit when there is none", () => {
    renderPage();
    expect(screen.getByText("Set limits on what you spend often")).toBeInTheDocument();
  });

  it("shows this month's limits and their total, worked out again by hand", () => {
    settings.set(PLANNER_KEYS.lines, [GROCERIES, FUEL, MISC]);
    renderPage();
    // By hand: groceries 30,50 + 15,39 = 45,89 of 320; fuel nothing of 160.
    const groceries = screen.getByRole("button", { name: "Groceries: its months" });
    expect(within(groceries).getByText("€274.11")).toBeInTheDocument(); // 320 − 45,89
    expect(within(groceries).getByText(/€45\.89 of €320\.00/)).toBeInTheDocument();
    expect(within(groceries).getByText("Within")).toBeInTheDocument();
    // The month: 45,89 of 480, 434,11 left over the 25 days from the 7th.
    expect(screen.getByText("€45.89")).toBeInTheDocument();
    expect(screen.getByText("€434.11 left · 25 days to go")).toBeInTheDocument();
    // A line with no categories cannot be measured, and says so.
    expect(screen.getByRole("region", { name: "Without categories" })).toHaveTextContent("Misc");
  });

  it("steps back a month, where a passed limit says it, in a word as well as a colour", async () => {
    settings.set(PLANNER_KEYS.lines, [GROCERIES, FUEL]);
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    const fuel = screen.getByRole("button", { name: "Fuel: its months" });
    expect(within(fuel).getByText("Over")).toBeInTheDocument();
    expect(within(fuel).getByText("€10.00")).toBeInTheDocument(); // 170 − 160
    const groceries = screen.getByRole("button", { name: "Groceries: its months" });
    expect(within(groceries).getByText("Close")).toBeInTheDocument(); // 290 of 320 is past 80%
    // The month: 460 of 480 → 20 left, said in the past.
    expect(screen.getByText("€20.00 was left")).toBeInTheDocument();
  });

  it("opens a limit's months on the month on show", async () => {
    settings.set(PLANNER_KEYS.lines, [GROCERIES]);
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Groceries: its months" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText(/December 2026/)).toBeInTheDocument();
  });
});

// 2026-12-09, the owner's «μία γκρι ενότητα»: a limit not running in the month
// shown is listed under the month, grey, with when it runs and a ⋮ to change or
// delete it — the delete asked first, and written to the Planner's own key.
describe("limits not counted this month", () => {
  const PRESENTS: BudgetLine = { id: "p", label: "Presents", amount: 80, kind: "expense", from: "2027-02", categoryIds: ["gifts"] };
  const MOVE: BudgetLine = { id: "mv", label: "Move", amount: 300, kind: "expense", from: "2026-09", to: "2026-11", categoryIds: ["boxes"] };

  it("lists them grey, said as coming or over, and keeps them out of the month", () => {
    settings.set(PLANNER_KEYS.lines, [GROCERIES, PRESENTS, MOVE]);
    renderPage();
    const away = screen.getByRole("region", { name: "Not counted this month" });
    expect(within(away).getByText("Presents")).toBeInTheDocument();
    expect(within(away).getByText("coming")).toBeInTheDocument();
    expect(within(away).getByText("over")).toBeInTheDocument();
    expect(within(away).getByText(/from Feb 2027 · limit €80.00/)).toBeInTheDocument();
    // The month's own list holds only the groceries.
    expect(screen.getByRole("list", { name: "Budgets" }).textContent).not.toMatch(/Presents|Move/);
  });

  it("deletes one only after asking, from the Planner's list too", async () => {
    settings.set(PLANNER_KEYS.lines, [GROCERIES, MOVE]);
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Move”" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByText("Delete limit?")).toBeInTheDocument();
    expect((settings.get(PLANNER_KEYS.lines) as BudgetLine[]).map((l) => l.id)).toEqual(["g", "mv"]);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect((settings.get(PLANNER_KEYS.lines) as BudgetLine[]).map((l) => l.id)).toEqual(["g"]);
    expect(screen.queryByRole("region", { name: "Not counted this month" })).toBeNull();
  });
});
