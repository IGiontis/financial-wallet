import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { GoalCard } from "./InvestmentsShared";
import { GoalDetailsModal } from "./GoalDetailsModal";
import { PUT_ASIDE } from "../goalCategory";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";

// A goal that filled and is spent bit by bit, one spent from before it filled, and one kept for a time of need:
// on the card and on its sheet. The trip: 700 put together, a hotel of 200 paid, 500 still in it.

const store = vi.hoisted(() => ({ transactions: undefined as unknown[] | undefined }));
vi.mock("../../debts/useDebts", () => ({ useDebts: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: "" }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../useInvestments", () => ({ useContributions: () => ({ data: [], isLoading: false }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: store.transactions }), useCategories: () => ({ data: [] }) }));

const day = new Date(2026, 10, 1);
const money = (n: number) => `€${n.toFixed(2)}`;
const expense = (id: string, amount: number) => ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, fromGoalId: "trip", fromGoalAmount: amount, date: day, createdAt: day, updatedAt: day }) as Transaction;
const trip = (more: Partial<InvestmentGoalWithStats> = {}) =>
  ({
    id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "custom", categoryId: "travel",
    targetAmount: 700, totalDeposited: 700, totalWithdrawn: 200, totalSaved: 500, spentSoFar: 200, remaining: 0, percentageReached: 100,
    status: "completed", isActive: true, isCompleted: true, createdAt: day, updatedAt: day, ...more,
  }) as InvestmentGoalWithStats;
const unspent = trip({ totalWithdrawn: 0, totalSaved: 700, spentSoFar: undefined });
// 500 of 1.000 put together, 200 of them spent.
const early = trip({ targetAmount: 1000, totalDeposited: 500, totalSaved: 300, remaining: 500, percentageReached: 50, status: undefined, isCompleted: false });
const cushion = trip({ name: "Rainy day", categoryId: PUT_ASIDE, totalWithdrawn: 0, totalSaved: 700, spentSoFar: undefined });
const refilling = trip({ name: "Rainy day", categoryId: PUT_ASIDE, totalWithdrawn: 150, totalSaved: 550, spentSoFar: undefined, remaining: 150, percentageReached: 78.57, status: undefined, isCompleted: false });

beforeAll(async () => void (await i18n.changeLanguage("en")));
beforeEach(() => {
  store.transactions = [expense("hotel", 200)];
});

const acts = () => ({ onViewHistory: vi.fn(), onAddDeposit: vi.fn(), onWithdraw: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onTogglePause: vi.fn(), onEnd: vi.fn(), onExpense: vi.fn(), onReopen: vi.fn() });
function card(goal: InvestmentGoalWithStats) {
  const a = acts();
  const view = render(
    <MemoryRouter>
      <GoalCard goal={goal} formatCurrency={money} {...a} />
    </MemoryRouter>,
  );
  return { ...a, unmount: view.unmount };
}
const box = (label: string) => screen.getByText(label).previousElementSibling!.textContent;
const footer = (sheet: HTMLElement) => within(sheet.querySelector(".modal-footer") as HTMLElement).getAllByRole("button").map((b) => b.textContent?.trim());
const button = (name: string | RegExp) => screen.queryByRole("button", { name });

describe("a goal that filled, spent bit by bit", () => {
  it("shows what was saved, spent and left, and the two things to do with it", async () => {
    const { onExpense, onEnd } = card(trip());
    expect(screen.getByText("Collected ✓")).toBeInTheDocument();
    expect(screen.getByText("You saved all you wanted")).toBeInTheDocument();
    expect(screen.getByText("1 expense so far")).toBeInTheDocument();
    // 700 − 200 = 500
    expect([box("saved"), box("spent"), box("left")]).toEqual(["€700.00", "€200.00", "€500.00"]);
    await userEvent.click(button("Expense")!);
    expect(onExpense).toHaveBeenCalledWith(trip());
    await userEvent.click(button("It's over")!);
    expect(onEnd).toHaveBeenCalledWith(trip());
  });

  it("the history is in the menu, not beside them", async () => {
    const { onViewHistory } = card(trip());
    expect(button("History")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Trip" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "History" }));
    expect(onViewHistory).toHaveBeenCalledOnce();
  });

  it("nothing spent yet: says so", () => {
    store.transactions = [];
    card(unspent);
    expect(screen.getByText("You haven't spent anything yet")).toBeInTheDocument();
    expect([box("saved"), box("spent"), box("left")]).toEqual(["€700.00", "€0.00", "€700.00"]);
  });

  it("an expense above what was left counts whole: 200 + 560,50, and nothing is left", () => {
    store.transactions = [expense("hotel", 200), { ...expense("dinner", 560.5), fromGoalAmount: 500 }];
    card(trip({ totalSaved: 0, totalWithdrawn: 700, spentSoFar: 700 }));
    expect([box("saved"), box("spent"), box("left")]).toEqual(["€700.00", "€760.50", "€0.00"]);
    expect(screen.getByText("2 expenses so far")).toBeInTheDocument();
    expect(button("It's over")).not.toBeNull();
  });

  it("its sheet says the same, and gives way to what it opens", async () => {
    const a = acts();
    const onClose = vi.fn();
    const onBack = vi.fn();
    render(<GoalDetailsModal goal={trip()} formatCurrency={money} {...a} onClose={onClose} onBack={onBack} />);
    const sheet = screen.getByRole("dialog");
    for (const words of ["Collected ✓", "You saved all you wanted", "1 expense so far", "€700.00", "€200.00", "€500.00"]) expect(sheet).toHaveTextContent(words);
    expect(button(/Withdraw/)).toBeNull();
    expect(footer(sheet)).toEqual(["Actions", "+ Expense"]);
    await userEvent.click(within(sheet).getByRole("button", { name: "+ Expense" }));
    expect([a.onExpense.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
    // The way back goes with it: cancelled there, this window opens again, on the view it was pressed on.
    a.onExpense.mock.calls[0][1]();
    expect(onBack).toHaveBeenLastCalledWith("goal");
    await userEvent.click(within(sheet).getByRole("button", { name: "Actions" }));
    await userEvent.click(within(sheet).getByRole("button", { name: /^It's over/ }));
    expect(a.onEnd).toHaveBeenCalledOnce();
    a.onEnd.mock.calls[0][1]();
    expect(onBack).toHaveBeenLastCalledWith("actions");
  });
});

describe("spent from before it filled", () => {
  it("the ordinary card, with one line for it, and the next expense", async () => {
    const { onExpense } = card(early);
    expect(screen.getByText("You spent €200.00 · €300.00 left")).toBeInTheDocument();
    // 300 in it and 200 spent, of 1.000.
    expect([box("put in"), box("missing"), box("total")]).toEqual(["€500.00", "€500.00", "€1000.00"]);
    // Three buttons, on one line: the deposit by its short name.
    expect([!!button("Deposit"), !!button("Withdraw"), button("History"), button("It's over")]).toEqual([true, true, null, null]);
    await userEvent.click(button("Expense")!);
    expect(onExpense).toHaveBeenCalledWith(early);
  });

  it("offered from the first money in it: not on an empty one, nor on one that is paused", () => {
    const first = trip({ targetAmount: 1000, totalDeposited: 50, totalWithdrawn: 0, totalSaved: 50, spentSoFar: undefined, remaining: 950, percentageReached: 5, status: undefined, isCompleted: false });
    const offers = (goal: InvestmentGoalWithStats) => {
      const { unmount } = card(goal);
      const there = !!button("Expense");
      unmount();
      return there;
    };
    expect([offers(first), offers({ ...first, totalDeposited: 0, totalSaved: 0 }), offers({ ...first, isActive: false }), offers(refilling)]).toEqual([true, false, false, false]);
    card(first);
    expect(box("left")).toBe("€950.00");
  });

  it("the same line on its sheet, once; to read first, what can be done one press in", async () => {
    render(<GoalDetailsModal goal={early} formatCurrency={money} {...acts()} onClose={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getAllByText("You spent €200.00 · €300.00 left")).toHaveLength(1);
    const sheet = screen.getByRole("dialog");
    expect(footer(sheet)).toEqual(["Actions", "Add"]);
    expect(sheet.querySelectorAll(".btn-primary")).toHaveLength(1);
    // Only its history among the figures: to read as well.
    expect(within(within(sheet).getByRole("group")).getAllByRole("button").map((row) => row.textContent)).toEqual(["HistoryEvery deposit and withdrawal"]);
    await userEvent.click(within(sheet).getByRole("button", { name: "Actions" }));
    expect(sheet.querySelector(".modal-footer")).toBeNull();
    expect(within(within(sheet).getByRole("group", { name: "Actions" })).getAllByRole("button").map((row) => row.textContent)).toEqual([
      "WithdrawYou take money out of the goal",
      "+ ExpenseSomething you pay with its money",
      "What became of the money?Spent, kept for something else, or back",
      "EditName, amount, deadline",
      "PauseIt stops asking you for money",
      "Delete",
    ]);
  });

  it("money taken out from its actions: back to the figures it changed", async () => {
    const sheet = (goal: InvestmentGoalWithStats) => <GoalDetailsModal goal={goal} formatCurrency={money} {...acts()} onClose={vi.fn()} onBack={vi.fn()} opensOn="actions" />;
    const { rerender } = render(sheet(early));
    rerender(sheet({ ...early }));
    expect(button(/^Withdraw/)).toBeInTheDocument();
    rerender(sheet({ ...early, totalSaved: early.totalSaved - 50 }));
    expect(button(/^Withdraw/)).toBeNull();
    expect(footer(screen.getByRole("dialog"))).toEqual(["Actions", "Add"]);
  });
});

describe("kept for a time of need", () => {
  it("full: it is ready, nobody asks when it ends, and money is taken when needed", async () => {
    const { onWithdraw } = card(cushion);
    expect(screen.getByText(/Ready$/)).toBeInTheDocument();
    expect(screen.getByText("It stays there for a time of need")).toBeInTheDocument();
    expect([button("Expense"), button("It's over"), button("What became of the money?")]).toEqual([null, null, null]);
    await userEvent.click(button("I took money")!);
    expect(onWithdraw).toHaveBeenCalledWith(cushion);
  });

  it("after taking some: what is missing, and both ways", () => {
    card(refilling);
    expect(screen.getByText("Refilling")).toBeInTheDocument();
    expect(screen.getByText("€150.00 missing to be full again")).toBeInTheDocument();
    expect([!!button("I took money"), !!button(/deposit/i)]).toEqual([true, true]);
  });

  it("never full yet: an ordinary goal", () => {
    card(trip({ categoryId: PUT_ASIDE, totalDeposited: 300, totalWithdrawn: 0, totalSaved: 300, spentSoFar: undefined, remaining: 400, percentageReached: 42.86, status: undefined, isCompleted: false }));
    expect(screen.queryByText("Refilling")).toBeNull();
  });

  it("its sheet: ready, with «I took money» alone", async () => {
    const a = acts();
    render(<GoalDetailsModal goal={cushion} formatCurrency={money} {...a} onClose={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("It stays there for a time of need");
    expect(button("It's over")).toBeNull();
    expect(footer(screen.getByRole("dialog"))).toEqual(["Actions", "I took money"]);
    await userEvent.click(button("I took money")!);
    expect(a.onWithdraw).toHaveBeenCalledOnce();
  });
});
