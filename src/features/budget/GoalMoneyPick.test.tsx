import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import i18n from "../../i18n";
import type { InvestmentContribution, InvestmentGoal } from "../../shared/types/IndexTypes";
import AddTransactionModal from "../transactions/components/AddTransactionModal";
import GoalMoneyPick from "./GoalMoneyPick";
import type { GoalMoneyKind } from "./goalMoneyChoices";

// «Νέα συναλλαγή» → a goal or an investment → in or out → which one → the wizard its page opens, in one window.

const api = vi.hoisted(() => ({
  getInvestmentGoals: vi.fn(),
  getAllContributions: vi.fn(),
  getCategories: vi.fn(async () => []),
  getTransactions: vi.fn(async () => []),
  createContributionWithTransaction: vi.fn(async (..._args: unknown[]) => undefined),
  newDocId: vi.fn(() => "new-id"),
}));
vi.mock("../../firebase/firestore", async (original) => ({ ...(await original<object>()), ...api }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", async (original) => ({
  ...(await original<object>()),
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../accounts/useMoneyAccounts", () => ({
  useAccountList: () => [],
  useMoneyAccounts: () => ({ accounts: [], checkIns: [], setCheckIns: vi.fn(), transactions: [], latest: undefined, isLoading: false }),
}));

const day = new Date(2026, 5, 2);
const goal = (id: string, name: string, more: Partial<InvestmentGoal> = {}): InvestmentGoal => ({ id, userId: "u1", name, goalType: "targeted", targetAmount: 1000, isActive: true, isCompleted: false, createdAt: day, updatedAt: day, ...more }) as InvestmentGoal;
const invest = (id: string, name: string, more: Partial<InvestmentGoal> = {}) => goal(id, name, { goalType: "open_ended", targetAmount: undefined, ...more });
const put = (goalId: string, amount: number): InvestmentContribution => ({ id: `c-${goalId}`, userId: "u1", goalId, amount, contributionType: "deposit", date: day, createdAt: day, updatedAt: day }) as InvestmentContribution;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  api.createContributionWithTransaction.mockClear();
});

const has = (goals: InvestmentGoal[], contributions: InvestmentContribution[] = []) => {
  api.getInvestmentGoals.mockResolvedValue(goals);
  api.getAllContributions.mockResolvedValue(contributions);
};

/** The two windows as their host keeps them. */
function Host() {
  const [of, setOf] = useState<GoalMoneyKind | null>(null);
  return of ? <GoalMoneyPick of={of} onClose={() => setOf(null)} onBack={() => setOf(null)} /> : <AddTransactionModal isOpen onClose={() => {}} categories={[]} onSubmit={async () => {}} onPickTransfer={() => {}} onPickGoalMoney={setOf} />;
}

async function open(tile?: "A goal" | "An investment") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })}>
      <MemoryRouter>
        <Host />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  if (tile) await userEvent.click(await screen.findByRole("button", { name: tile }));
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const rail = () => [...screen.getByRole("dialog").querySelectorAll("[class*=stepLabel]")].map((label) => label.textContent);
const now = () => within(screen.getByRole("dialog")).getAllByRole("button").find((b) => b.getAttribute("aria-current") === "step")?.textContent;
/** The names offered, not the steps or the buttons under them. */
const offered = () => [...screen.getByRole("group").querySelectorAll("button")].map((b) => b.textContent);

describe("what «New transaction» offers under expense, income and transfer", () => {
  it.each([
    ["nothing with no goal and no investment", [], []],
    ["only the goal", [goal("g", "Trip")], ["A goal"]],
    ["only the investment", [invest("i", "Fund")], ["An investment"]],
    ["both", [goal("g", "Trip"), invest("i", "Fund")], ["A goal", "An investment"]],
    ["nothing for ones on pause", [goal("g", "Trip", { isActive: false }), invest("i", "Fund", { isActive: false })], []],
  ])("%s", async (_what, goals, tiles) => {
    has(goals, [put("g", 50), put("i", 50)]);
    await open();
    await waitFor(() => expect(api.getInvestmentGoals).toHaveBeenCalled());
    if (tiles.length > 0) await screen.findByRole("button", { name: tiles[0] });
    expect(["A goal", "An investment"].filter((name) => screen.queryByRole("button", { name }))).toEqual(tiles);
    expect(!!screen.queryByText("or for")).toBe(tiles.length > 0);
    expect(screen.getByRole("button", { name: /^Transfer/ })).toBeInTheDocument();
  });
});

describe("in or out, then which one, as the first two steps", () => {
  it("offers for each way only those that can take it", async () => {
    // Full: nothing more goes in. Empty: nothing to take out.
    has([goal("g1", "Trip"), goal("g2", "Laptop"), goal("g3", "Full"), goal("g4", "Paused", { isActive: false })], [put("g1", 300), put("g3", 1000), put("g4", 100)]);
    await open("A goal");
    expect(rail()).toEqual(["In/out", "Goal", "Where to", "Card", "When", "Amount", "Review"]);
    expect(now()).toBe("1In/out");

    await press(/^Deposit/);
    expect(now()).toBe("2Goal");
    expect(offered()).toEqual([expect.stringContaining("Trip€300.00 saved"), expect.stringContaining("Laptop€0.00 saved")]);

    await press(/Back/);
    // Only one goal has money to give: it is taken as given, and its step still opens it.
    await press(/^Withdrawal/);
    expect(now()).toMatch(/^3/);
    expect(screen.getByRole("dialog")).toHaveTextContent("Trip");
    await press("2Goal");
    expect(offered()).toEqual([expect.stringContaining("TripIt holds €300.00")]);
  });

  it("a deposit into the goal chosen is written once, on that goal, with its line in the transactions", async () => {
    has([goal("g1", "Trip"), goal("g2", "Laptop")], [put("g1", 300)]);
    await open("A goal");
    await press(/^Deposit/);
    await press(/Laptop/);
    // One window throughout.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await userEvent.click(screen.getByRole("radio", { name: /stays on my card/ }));
    for (let i = 0; i < 4 && !screen.queryByLabelText(/^Amount/); i++) if (screen.queryByRole("button", { name: /^Next/ })) await press(/^Next/);
    await userEvent.type(screen.getByLabelText(/^Amount/), "120");
    await press(/^Next/);
    await press("Add deposit");

    await waitFor(() => expect(api.createContributionWithTransaction).toHaveBeenCalledTimes(1));
    const [user, contribution, mirror] = api.createContributionWithTransaction.mock.calls[0] as unknown as [string, Record<string, unknown>, Record<string, unknown>];
    expect(user).toBe("u1");
    expect(contribution).toMatchObject({ goalId: "g2", amount: 120, contributionType: "deposit" });
    expect(mirror).toMatchObject({ amount: 120, isGoalTransaction: true });
  });

  it("an investment skips the goal's own question; with one of it and nothing in it, its deposit opens at once", async () => {
    has([invest("i", "Fund")]);
    await open("An investment");
    expect(rail()).toEqual(["In/out", "Investment", "Card", "When", "Amount", "Review"]);
    expect(now()).toMatch(/^3/);
    // Back goes a step at a time, and out to the kinds from the first.
    await press(/Back/);
    expect(now()).toBe("2Investment");
    await press(/Back/);
    expect(offered()).toEqual(["DepositMoney into the investment"]);
    await press(/Back/);
    expect(await screen.findByRole("button", { name: /^Expense/ })).toBeInTheDocument();
  });
});
