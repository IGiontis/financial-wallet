import { describe, it, expect, vi, beforeAll } from "vitest";
import { act, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { GoalStacks } from "./GoalStacks";
import type { GoalGroup } from "./goalGrouping";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

// A goal's line in the list: the bar that shows how far, a tap that opens the
// goal's sheet with every action in it, and a "+" of its own.

// The mark for what someone else paid reads the debts; it has its own test.
vi.mock("../../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: undefined }), useCategories: () => ({ data: [{ id: "travel", name: "Travel", type: "expense", icon: "✈️" }] }) }));
vi.mock("./CoveredMark", () => ({ CoveredMark: () => null }));
vi.mock("../../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: "" }) }));

const fmt = (n: number) => `€${n.toFixed(2)}`;
const laptop = {
  id: "laptop",
  name: "Laptop",
  goalType: "targeted",
  targetAmount: 1200,
  totalSaved: 200,
  totalDeposited: 200,
  totalWithdrawn: 0,
  remaining: 1000,
  percentageReached: (200 / 1200) * 100,
  isActive: true,
  isCompleted: false,
  status: "behind",
  monthlyRequired: 600,
  deadline: new Date(2026, 10, 15),
  createdAt: new Date(2026, 8, 1),
} as unknown as InvestmentGoalWithStats;

const group = (goals: InvestmentGoalWithStats[]): GoalGroup => ({ id: "soon", label: "Soon", goals, remaining: 1000, monthlyNeeded: 600 }) as GoalGroup;

const actions = () => ({ onViewHistory: vi.fn(), onAddDeposit: vi.fn(), onWithdraw: vi.fn(), onDelete: vi.fn(), onEdit: vi.fn(), onTogglePause: vi.fn() });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a goal's line in the list", () => {
  it("fills the bar by how far the goal is", () => {
    const { container } = render(<GoalStacks groups={[group([laptop])]} storageKey="t" formatCurrency={fmt} {...actions()} />);
    const fill = container.querySelector<HTMLElement>("[class*='fill']")!;

    expect(fill.style.width).toBe(`${(200 / 1200) * 100}%`);
    // Empty-coloured goals fall back to the token instead of drawing nothing.
    expect(fill.style.background).not.toBe("");
    expect(screen.getByText("16%")).toBeInTheDocument();
  });

  it("almost full is 99%, on the line and in its sheet; 100% only once it is full", async () => {
    const at = (saved: number) => ({ ...laptop, totalSaved: saved, percentageReached: (saved / 1200) * 100 });
    const { unmount } = render(<GoalStacks groups={[group([at(1199.99)])]} storageKey="t" formatCurrency={fmt} {...actions()} />);
    expect(screen.getByText("99%")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Laptop: details/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("99%");
    expect(screen.queryByText("100%")).toBeNull();
    unmount();

    render(<GoalStacks groups={[group([at(1200)])]} storageKey="t" formatCurrency={fmt} {...actions()} />);
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("opens the goal's sheet when tapped, with the money moves and the rest in it", async () => {
    const a = actions();
    render(<GoalStacks groups={[group([laptop])]} storageKey="t" formatCurrency={fmt} {...a} />);

    await userEvent.click(screen.getByRole("button", { name: /Laptop: details/ }));
    const sheet = screen.getByRole("dialog");
    // The same figures as the row: saved, and of what.
    expect(sheet).toHaveTextContent(/€200.00/);
    expect(sheet).toHaveTextContent(/€1200.00/);
    expect(sheet).toHaveTextContent("16%");

    await userEvent.click(within(sheet).getByRole("button", { name: "Actions" }));
    await userEvent.click(within(sheet).getByRole("button", { name: /Withdraw/ }));
    expect(a.onWithdraw).toHaveBeenCalledWith(laptop);
    await userEvent.click(within(sheet).getByRole("button", { name: /Edit/ }));
    expect(a.onEdit).toHaveBeenCalledWith(laptop);
  });

  it("closes the sheet before asking about a delete", async () => {
    const a = actions();
    render(<GoalStacks groups={[group([laptop])]} storageKey="t" formatCurrency={fmt} {...a} />);

    await userEvent.click(screen.getByRole("button", { name: /Laptop: details/ }));
    for (const name of ["Actions", "Delete"]) await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
    expect(a.onDelete).toHaveBeenCalledWith(laptop, expect.any(Function));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // What the page calls when the question is cancelled.
    act(() => a.onDelete.mock.calls[0][1]());
    expect(screen.getByRole("dialog")).toHaveTextContent("Laptop");
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("puts money in from the '+' without opening the sheet", async () => {
    const a = actions();
    render(<GoalStacks groups={[group([laptop])]} storageKey="t" formatCurrency={fmt} {...a} />);

    await userEvent.click(screen.getByRole("button", { name: /Add deposit — Laptop/ }));
    expect(a.onAddDeposit).toHaveBeenCalledWith(laptop);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("a goal spent bit by bit, on its line", () => {
  const show = (goal: Partial<InvestmentGoalWithStats>) => render(<GoalStacks groups={[group([{ ...laptop, targetPeriod: "custom", ...goal } as InvestmentGoalWithStats])]} storageKey="t" formatCurrency={fmt} {...actions()} />);

  it("full: collected, what was spent and what is left", () => {
    // 1.200 put together, 340,40 spent.
    show({ totalSaved: 859.6, spentSoFar: 340.4, remaining: 0, percentageReached: 100, isCompleted: true, status: "completed" });
    expect(screen.getByText("Collected ✓ · You spent €340.40 · €859.60 left")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("not full yet: one more line for it", () => {
    show({ totalSaved: 100, spentSoFar: 100 });
    expect(screen.getByText("You spent €100.00 · €100.00 left")).toBeInTheDocument();
  });

  it("nothing spent: no such line", () => {
    show({});
    expect(screen.queryByText(/You spent/)).toBeNull();
  });
});

describe("what the goals are for", () => {
  const show = (over: Partial<GoalGroup>, goal = laptop) => {
    const onPickWhy = vi.fn();
    render(<GoalStacks groups={[{ ...group([goal]), ...over }]} storageKey="t" formatCurrency={fmt} {...actions()} onPickWhy={onPickWhy} />);
    return onPickWhy;
  };
  const question = () => screen.queryByRole("button", { name: /^What is it for\?/ });

  it("a goal never asked has the question on its line, which asks it without opening the goal", async () => {
    const onPickWhy = show({ id: "none", label: "No category", unanswered: true });
    await userEvent.click(question()!);
    expect(onPickWhy).toHaveBeenCalledExactlyOnceWith(laptop);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("an answered one has no question; its stack says the category's icon and name", () => {
    show({ id: "travel", label: "Travel", icon: "✈️" });
    expect(question()).toBeNull();
    expect(screen.getByRole("button", { name: /✈️\s*Travel\s*1/ })).toBeInTheDocument();
  });

  it("a stack named by its icon says the icon once", () => {
    show({ id: "🚗", label: "🚗", icon: "🚗" });
    expect(screen.getAllByText("🚗")).toHaveLength(1);
  });

  it.each([
    ["travel", "✈️ Travel · "],
    ["aside", "🛟 Just put aside · "],
  ])("its sheet says it (%s)", async (categoryId, words) => {
    show({}, { ...laptop, categoryId });
    await userEvent.click(screen.getByRole("button", { name: /Laptop: details/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent(words);
  });

  it("with no answer the sheet says only what it said before", async () => {
    show({});
    await userEvent.click(screen.getByRole("button", { name: /Laptop: details/ }));
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/Travel|put aside|undefined/);
  });
});
