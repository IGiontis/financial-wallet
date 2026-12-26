import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import GoalsPage from "../../goals/GoalsPage";
import { deletionLines } from "./deletionLines";
import { HistoryModal } from "./GoalHistory";
import { computeGoalStats } from "../investmentsUtils";
import { readCheckIns, type MoneyAccount } from "../../accounts/accountsUtils";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../../../shared/types/IndexTypes";

// The trip: 500 and 300 put in, 350 taken out. One deposit is deleted from its history.

const api = vi.hoisted(() => ({ getInvestmentGoals: vi.fn(), getAllContributions: vi.fn(), deleteContribution: vi.fn(), getDebts: vi.fn(async () => []), getDebtPayments: vi.fn(async () => []), getTransactions: vi.fn(async () => []), getCategories: vi.fn(async () => []) }));
vi.mock("../../../firebase/firestore", () => api);
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react-toastify", async (original) => ({ ...(await original<typeof import("react-toastify")>()), toast }));
const store = vi.hoisted(() => ({ transactions: [] as unknown[], latest: undefined as unknown, accounts: [] as unknown[] }));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useAccountList: () => store.accounts, useMoneyAccounts: () => ({ ...store, checkIns: [], setCheckIns: vi.fn(), isLoading: false }) }));

const born = new Date(2026, 5, 1);
const trip = (more: Partial<InvestmentGoal> = {}): InvestmentGoal => ({ id: "g1", userId: "u1", name: "Trip", goalType: "targeted", targetAmount: 1000, isActive: true, isCompleted: false, createdAt: born, updatedAt: born, ...more });
const move = (id: string, contributionType: "deposit" | "withdrawal", amount: number, notes: string, more: Partial<InvestmentContribution> = {}): InvestmentContribution => ({ id, userId: "u1", goalId: "g1", amount, contributionType, date: new Date(2026, 5, 2), notes, accountId: "revolut", createdAt: born, updatedAt: born, ...more });
const twin = (c: InvestmentContribution) => ({ ...c, id: `t-${c.id}`, type: "investment", categoryId: "", description: "Trip", isInvestmentTransaction: true, isGoalTransaction: true }) as unknown as Transaction;
const CARDS: MoneyAccount[] = [{ id: "revolut", name: "Revolut", kind: "bank", main: true }];

function given(goal: InvestmentGoal, moves: InvestmentContribution[]) {
  api.getInvestmentGoals.mockResolvedValue([goal]);
  api.getAllContributions.mockResolvedValue(moves);
  store.transactions = moves.filter((m) => !m.coveredBy).map(twin);
}

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  localStorage.clear();
  Object.values(toast).forEach((said) => said.mockClear());
  api.deleteContribution.mockReset().mockImplementation(async (_uid: string, c: InvestmentContribution) => ({ transactionId: `t-${c.id}` }));
  store.accounts = CARDS;
  store.latest = readCheckIns([{ id: "c", at: new Date(2026, 5, 1).toISOString(), amounts: { revolut: 2000 } }], CARDS, [])[0];
  given(trip(), [move("a", "deposit", 500, "salary"), move("b", "deposit", 300, "bonus"), move("w", "withdrawal", 350, "changed my mind")]);
});

const dialog = async (title: string | RegExp) => (await screen.findByText(title, { selector: ".modal-title" })).closest<HTMLElement>("[role=dialog]")!;
const history = () => dialog(/Trip — History/);
async function openHistory() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })}>
      <MemoryRouter initialEntries={[{ pathname: "/goals", state: { goal: "g1" } }]}>
        <GoalsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const shown = await history();
  await within(shown).findAllByText(/€/);
  return shown;
}

describe("what a delete does to the cards", () => {
  const format = (n: number) => `€${n}`;
  it("each card by its name, before and after, or left as it is when its balance is not known", () => {
    expect(deletionLines([{ accountId: "revolut", before: 50, after: 80 }, { accountId: "gone" }], CARDS, format, i18n.t).map((l) => [l.label, l.value])).toEqual([
      ["Revolut", "€50 → €80"],
      [expect.stringMatching(/deleted/i), "unchanged"],
    ]);
  });
});

describe("an investment's deposit", () => {
  const put = move("a", "deposit", 200, "ETF");
  const fund = (more: Partial<InvestmentGoal> = {}) => computeGoalStats(trip({ name: "Fund", goalType: "open_ended", targetAmount: undefined, ...more }), [put]);
  const show = (goal = fund()) => {
    given(goal, [put]);
    store.transactions = [{ ...twin(put), isGoalTransaction: undefined }];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HistoryModal goal={goal} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={() => {}} />
      </QueryClientProvider>,
    );
  };

  it("left a card, and goes back to it", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: /ETF/ }));
    const own = await dialog("Deposit");
    expect(within(own).getByText("Came out of")).toBeInTheDocument();
    await userEvent.click(within(own).getByRole("button", { name: "Delete" }));
    const asked = await dialog("Delete deposit?");
    // 2.000 read on the 1st, 200 out on the 2nd.
    expect(within(asked).getByText("Revolut").parentElement).toHaveTextContent("€1800.00 → €2000.00");
    expect(asked).toHaveTextContent("€200.00 → €0.00");
  });

  it("of a closed one stays, said in its own words", async () => {
    show(fund({ ended: { how: "back", on: "2026-06-20", saved: 200, spent: 0, contributionIds: [], transactionIds: [] } }));
    await userEvent.click(await screen.findByRole("button", { name: /ETF/ }));
    expect(within(await dialog("Deposit")).getByRole("note")).toHaveTextContent("The investment is closed.");
  });
});

describe("a deposit in a goal's history", () => {
  it("opens as its own window, says what it was, and gives the history back", async () => {
    await userEvent.click(await within(await openHistory()).findByRole("button", { name: /bonus/ }));
    const own = await dialog("Deposit");
    expect(within(own).getByText("+€300.00")).toBeInTheDocument();
    expect(within(own).getByText("Revolut")).toBeInTheDocument();
    expect(within(own).getByText("bonus")).toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    await userEvent.click(within(own).getByRole("button", { name: "Close" }));
    expect(await within(await history()).findByText("bonus")).toBeInTheDocument();
  });

  it("is deleted only once asked, saying what it changes, and the history's figures follow", async () => {
    await userEvent.click(await within(await openHistory()).findByRole("button", { name: /bonus/ }));
    await userEvent.click(within(await dialog("Deposit")).getByRole("button", { name: "Delete" }));
    const asked = await dialog("Delete deposit?");
    // 500 + 300 − 350 = 450 in it; 2.000 on the card, so 1.550 free.
    expect(asked).toHaveTextContent("€450.00 → €150.00");
    expect(asked).toHaveTextContent("€1550.00 → €1850.00");
    expect(asked).toHaveTextContent("It leaves Transactions too.");
    expect(asked).not.toHaveTextContent("no longer be full");
    expect(api.deleteContribution).not.toHaveBeenCalled();

    // Cancelled: its window again, and nothing gone.
    await userEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
    await userEvent.click(within(await dialog("Deposit")).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(await dialog("Delete deposit?")).getByRole("button", { name: "Delete" }));

    const after = await history();
    await waitFor(() => expect(within(after).queryByText("bonus")).toBeNull());
    expect(within(after).getByText("salary")).toBeInTheDocument();
    expect(after).toHaveTextContent("€150.00");
    expect(api.deleteContribution).toHaveBeenCalledTimes(1);
    expect(api.deleteContribution.mock.calls[0][1]).toMatchObject({ id: "b", amount: 300 });
  });

  it("refused by the server: it stays, and says so", async () => {
    api.deleteContribution.mockRejectedValue(new Error("no"));
    await userEvent.click(await within(await openHistory()).findByRole("button", { name: /bonus/ }));
    await userEvent.click(within(await dialog("Deposit")).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(await dialog("Delete deposit?")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The deposit wasn’t deleted. Please try again."));
    expect(await dialog("Delete deposit?")).toBeInTheDocument();
  });

  it("already used in part: no delete, and what is left of it", async () => {
    // 450 in it, less than the 500 of this one.
    await userEvent.click(await within(await openHistory()).findByRole("button", { name: /salary/ }));
    const own = await dialog("Deposit");
    expect(within(own).getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(within(own).getByRole("note")).toHaveTextContent("€450.00 is left");
  });

  it("that had filled the goal: the question says it will not be full any more", async () => {
    given(trip({ targetAmount: 800 }), [move("a", "deposit", 500, "salary"), move("b", "deposit", 300, "bonus")]);
    await userEvent.click(await within(await openHistory()).findByRole("button", { name: /bonus/ }));
    await userEvent.click(within(await dialog("Deposit")).getByRole("button", { name: "Delete" }));
    expect(await dialog("Delete deposit?")).toHaveTextContent("The goal will no longer be full.");
  });

  it("paid by someone who is owed for it: said, with where to go first", async () => {
    given(trip(), [move("a", "deposit", 500, "salary"), move("n", "deposit", 200, "hotel", { coveredBy: "Nikos", debtId: "d1", accountId: undefined })]);
    await userEvent.click(await within(await openHistory()).findByRole("button", { name: /hotel/ }));
    const own = await dialog("Deposit");
    expect(within(own).getByText("Paid by")).toBeInTheDocument();
    expect(within(own).getByRole("note")).toHaveTextContent("There is a debt for this money (Nikos)");
    expect(within(own).getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("says what an investment made, beside what is in it, and nothing of the kind when it made nothing", async () => {
    const stocks = computeGoalStats(trip({ goalType: "open_ended", targetAmount: undefined }), [move("a", "deposit", 1000, ""), move("w", "withdrawal", 1200, "", { date: new Date(2026, 5, 9) }), move("b", "deposit", 300, "", { date: new Date(2026, 5, 20) })]);
    const show = (goal: typeof stocks) =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <HistoryModal goal={goal} onClose={vi.fn()} formatCurrency={(n) => `€${n}`} />
        </QueryClientProvider>,
      );
    const cell = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
    const { unmount } = show(stocks);
    // 1.000 + 300 in, 1.200 out, 200 of it gain: 300 are in it.
    expect([cell("Deposited"), cell("Withdrawn"), cell("Gain"), cell("Net set aside")]).toEqual(["€1300", "€1200", "€200", "€300"]);
    unmount();
    show({ ...stocks, totalGain: undefined });
    expect(screen.queryByText("Gain")).toBeNull();
  });

  it("a withdrawal does not open: it is undone where it was made", async () => {
    const shown = await openHistory();
    expect(await within(shown).findByText("changed my mind")).toBeInTheDocument();
    expect(within(shown).queryByRole("button", { name: /changed my mind/ })).toBeNull();
  });
});
