import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import GoalsPage from "./GoalsPage";
import { hero, heroBar, heroFigure } from "../../test/heroCard";
import { tileOf } from "../../test/moneyTile";
import TransactionViewModal from "../transactions/components/TransactionsViewModal";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../../shared/types/IndexTypes";

// From a transaction's details to the goal it is tied to: the page opens on that goal's moves.

const api = vi.hoisted(() => ({ getInvestmentGoals: vi.fn(), getAllContributions: vi.fn(), getDebts: vi.fn(async () => []), getDebtPayments: vi.fn(async () => []), getTransactions: vi.fn(async () => []), getCategories: vi.fn(), updateInvestmentGoal: vi.fn(), reopenInvestmentGoal: vi.fn() }));
vi.mock("../../firebase/firestore", () => api);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], checkIns: [], setCheckIns: vi.fn(), transactions: [], latest: undefined, isLoading: false }) }));

const day = new Date(2026, 5, 2);
const goal = (id: string, name: string): InvestmentGoal => ({ id, userId: "u1", name, goalType: "targeted", targetAmount: 1000, isActive: true, isCompleted: false, createdAt: day, updatedAt: day });
const deposit = (goalId: string, amount: number, notes: string): InvestmentContribution => ({ id: `c-${goalId}`, userId: "u1", goalId, amount, contributionType: "deposit", date: day, notes, createdAt: day, updatedAt: day });
const laptop = { id: "t", userId: "u1", amount: 300, type: "expense", categoryId: "c", description: "Plaisio", date: day, createdAt: day, updatedAt: day, fromGoalId: "g2", fromGoalName: "Laptop", fromGoalAmount: 300 } as Transaction;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  localStorage.clear();
  api.getCategories.mockResolvedValue([{ id: "travel", name: "Travel", type: "expense", icon: "✈️" }]);
  api.updateInvestmentGoal.mockReset().mockResolvedValue(undefined);
  api.getInvestmentGoals.mockResolvedValue([goal("g1", "Trip"), goal("g2", "Laptop")]);
  api.getAllContributions.mockResolvedValue([deposit("g1", 50, "for the trip"), deposit("g2", 400, "for the laptop")]);
});

function open(entry: string | { pathname: string; state: unknown } = "/transactions") {
  const router = createMemoryRouter(
    [
      { path: "/transactions", element: <TransactionViewModal transaction={laptop} categories={[]} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={() => {}} /> },
      { path: "/goals", element: <GoalsPage /> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe("the goal a transaction asked for", () => {
  it("opens on its own moves, once: closed, it stays closed, and so on the way back", async () => {
    const router = open();
    await userEvent.click(screen.getByRole("link", { name: /Goal: Laptop/ }));

    const moves = (await screen.findByText(/Laptop — History/)).closest<HTMLElement>("[role=dialog]")!;
    expect(await within(moves).findByText("for the laptop")).toBeInTheDocument();
    expect(within(moves).queryByText("for the trip")).toBeNull();
    // The request is spent.
    expect(router.state.location).toMatchObject({ pathname: "/goals", state: null });

    await userEvent.click(within(moves).getAllByRole("button", { name: "Close" })[0]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(() => router.navigate("/transactions"));
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", { name: "Goals" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves the page's tab in the address, as on any other arrival", async () => {
    const router = open();
    await act(() => router.navigate("/goals"));
    expect(router.state.location.search).toBe("?tab=overview");
    await act(() => router.navigate("/transactions"));

    await userEvent.click(screen.getByRole("link", { name: /Goal: Laptop/ }));
    await screen.findByText(/Laptop — History/);
    expect(router.state.location.search).toBe("?tab=overview");
  });

  it("deleted meanwhile: the page as always, nothing over it", async () => {
    open({ pathname: "/goals", state: { goal: "gone" } });
    expect((await screen.findAllByText("Trip")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("what is asked from a goal's window", () => {
  it.each(["Delete", "What became of the money", "Expense"])("%s, cancelled: the window comes back, on its actions", async (ask) => {
    api.getTransactions.mockResolvedValue([]);
    api.getDebts.mockResolvedValue([]);
    api.getDebtPayments.mockResolvedValue([]);
    open("/goals?tab=list");
    await userEvent.click(await screen.findByRole("button", { name: /^Trip: details/ }));
    const details = () => waitFor(() => screen.getAllByRole("dialog").find((d) => within(d).queryByText("Name, amount, deadline"))!);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Actions" }));
    await userEvent.click(within(await details()).getByRole("button", { name: new RegExp(ask) }));
    await waitFor(() => expect(screen.getAllByRole("dialog").some((d) => within(d).queryByText("Name, amount, deadline"))).toBe(false));
    await userEvent.click(within(screen.getAllByRole("dialog")[0]).getAllByRole("button", { name: /Cancel|Close/ })[0]);
    expect(await details()).toBeInTheDocument();
  });
});

describe("the goals by month", () => {
  it("is how the list opens: each under its month, the months under their year with what is left of it", async () => {
    const on = (id: string, name: string, deadline: Date) => ({ ...goal(id, name), deadline });
    api.getInvestmentGoals.mockResolvedValue([on("g1", "Kitchen", new Date(2098, 9, 5)), on("g2", "Rome", new Date(2097, 2, 9)), on("g3", "Holidays", new Date(2097, 5, 1)), goal("g4", "Someday")]);
    open("/goals?tab=list");
    const year = await screen.findByRole("region", { name: "2097" });
    expect(within(year).getAllByRole("button", { expanded: true }).map((b) => b.textContent)).toEqual([expect.stringMatching(/^March1/), expect.stringMatching(/^June1/)]);
    expect(within(year).getByRole("button", { name: /^Rome: details/ })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "2098" })).getByRole("button", { name: /^Kitchen: details/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Someday: details/ }).closest("[aria-label='2098']")).toBeNull();
  });
});

// Grouped by what each goal is for, a goal without an answer is asked there.
describe("the goals by what they are for", () => {
  const stacks = () => screen.getAllByRole("button", { expanded: true }).map((b) => b.textContent);
  beforeEach(() => localStorage.setItem("goals:groupBy", JSON.stringify("category")));

  it("is the category, «just put aside», then those never asked", async () => {
    api.getInvestmentGoals.mockResolvedValue([goal("g1", "Trip"), { ...goal("g2", "Laptop"), categoryId: "aside" }, { ...goal("g3", "Sifnos"), categoryId: "travel" }]);
    open("/goals?tab=list");
    await screen.findByText("Travel");
    expect(stacks()).toEqual([expect.stringMatching(/^✈️Travel1/), expect.stringMatching(/^🛟Just put aside1/), expect.stringMatching(/^No category1/)]);
    // Only the one never asked has the question.
    expect(screen.getAllByRole("button", { name: /^What is it for\?/ })).toHaveLength(1);
  });

  it("answered from its line, the goal goes under its category at once, and only the answer is written", async () => {
    let written!: () => void;
    api.updateInvestmentGoal.mockImplementation(() => new Promise<void>((resolve) => (written = resolve)));
    open("/goals?tab=list");
    const [ask] = await screen.findAllByRole("button", { name: /^What is it for\?/ });
    const name = within(ask.closest("section")!).getAllByRole("button", { name: /: details/ })[0].getAttribute("aria-label")!;
    await userEvent.click(ask);
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("option", { name: /Travel/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    // The server has not answered yet.
    const travel = await screen.findByRole("button", { name: /^✈️\s*Travel\s*1/ });
    expect(within(travel.closest("section")!).getByRole("button", { name })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^What is it for\?/ })).toHaveLength(1);
    expect(api.updateInvestmentGoal).toHaveBeenCalledExactlyOnceWith(name.startsWith("Trip") ? "g1" : "g2", { categoryId: "travel" });
    await act(async () => written());
  });

  it("a grouping he picked before is kept", async () => {
    localStorage.setItem("goals:groupBy", JSON.stringify("progress"));
    open("/goals?tab=list");
    expect(await screen.findByRole("button", { name: /^1–24%/ })).toBeInTheDocument();
    expect(screen.queryByText("No category")).toBeNull();
  });
});

// A goal whose money was spent stays, done, with what it cost; and it can be opened again.
describe("a goal that has ended", () => {
  const ended = { how: "spent" as const, on: "2026-06-10", saved: 1000, spent: 950, contributionIds: ["out"], transactionIds: ["out-tx", "bought"], tiedIds: [] };
  const mirror = (id: string, type: "expense" | "goal", amount: number) => ({ id, userId: "u1", amount, type, categoryId: "travel", description: "Trip", date: day, createdAt: day, updatedAt: day, ...(id === "bought" && { fromGoalId: "g1", fromGoalName: "Trip", fromGoalAmount: 950 }) }) as Transaction;

  beforeEach(() => {
    api.reopenInvestmentGoal.mockReset().mockResolvedValue(undefined);
    api.getInvestmentGoals.mockResolvedValue([{ ...goal("g1", "Trip"), ended }]);
    api.getAllContributions.mockResolvedValue([deposit("g1", 1000, "saved"), { ...deposit("g1", 1000, "spent"), id: "out", contributionType: "withdrawal" }]);
    api.getTransactions.mockResolvedValue([mirror("out-tx", "goal", 1000), mirror("bought", "expense", 950)] as never);
  });

  it("reads done and full, says what it saved and cost, and takes no more money", async () => {
    open("/goals?tab=cards");
    expect(await screen.findByText("You saved €1000.00 and spent €950.00")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add deposit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "What became of the money?" })).toBeNull();
  });

  it("opened again, after asking: its closing records go and it is full with its money in", async () => {
    open("/goals?tab=cards");
    await userEvent.click(await screen.findByRole("button", { name: /^Trip: details/ }));
    for (const name of ["Actions", "Open it again"]) await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
    expect(api.reopenInvestmentGoal).not.toHaveBeenCalled();

    const ask = (await screen.findByText("Open it again?")).closest<HTMLElement>("[role=dialog]")!;
    expect(within(ask).getByText(/€1000\.00 in it/)).toBeInTheDocument();
    await userEvent.click(within(ask).getByRole("button", { name: "Open it again" }));

    await waitFor(() => expect(screen.queryByText("You saved €1000.00 and spent €950.00")).toBeNull());
    expect(api.reopenInvestmentGoal).toHaveBeenCalledExactlyOnceWith("u1", "g1", ended);
  });

  it("its money in another goal that has closed since: says why, and does not open", async () => {
    const to = { kind: "goal" as const, id: "g2", name: "Car", amount: 1000 };
    api.getInvestmentGoals.mockResolvedValue([{ ...goal("g1", "Trip"), ended: { ...ended, how: "moved", to } }, { ...goal("g2", "Car"), ended: { ...ended, how: "back" } }]);
    open("/goals?tab=cards");
    await userEvent.click(await screen.findByRole("button", { name: /^Trip: details/ }));
    for (const name of ["Actions", "Open it again"]) await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
    const ask = (await screen.findByText("Open it again?")).closest<HTMLElement>("[role=dialog]")!;
    expect(ask).toHaveTextContent("It can't open: the money went to the goal “Car”, which is closed. Open that one first.");
    expect(within(ask).getByRole("button", { name: "Open it again" })).toBeDisabled();
  });

  it("left closed: nothing is touched", async () => {
    open("/goals?tab=cards");
    await userEvent.click(await screen.findByRole("button", { name: /^Trip: details/ }));
    for (const name of ["Actions", "Open it again"]) await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
    const ask = (await screen.findByText("Open it again?")).closest<HTMLElement>("[role=dialog]")!;
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(api.reopenInvestmentGoal).not.toHaveBeenCalled();
    // The goal's window is back on its actions, and the goal still closed: in it and on the card.
    expect(await screen.findByRole("button", { name: "Open it again" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getAllByText("You saved €1000.00 and spent €950.00")).toHaveLength(2));
  });
});

describe("the overview's big card", () => {
  it("what the running goals hold, how far along they are and what is left, the other two figures beside it", async () => {
    open("/goals?tab=overview");
    await waitFor(() => expect(heroFigure()).toBe("€450.00"));
    // From the deposits: 50 + 400 of two goals of 1.000.
    expect(50 + 400).toBe(450);
    expect(hero()).toHaveTextContent(/^Put in€450\.00in 2 active goals€1550\.00 left$/);
    expect(heroBar()).toBeCloseTo((450 / 2000) * 100, 6);
    expect(tileOf("Active")).toHaveTextContent(/2/);
    expect(document.querySelectorAll("[class*=_tiles_] > *")).toHaveLength(2);
  });

  it("no goal running: zero and no bar", async () => {
    api.getInvestmentGoals.mockResolvedValue([]);
    api.getAllContributions.mockResolvedValue([]);
    open("/goals?tab=overview");
    await waitFor(() => expect(heroFigure()).toBe("€0.00"));
    expect(heroBar()).toBeUndefined();
  });
});
