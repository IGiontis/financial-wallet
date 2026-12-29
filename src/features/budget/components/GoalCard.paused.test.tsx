import { afterEach, describe, it, expect, vi, beforeAll } from "vitest";
import { use } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { GoalDetailsModal } from "./GoalDetailsModal";
import { projectedFinish } from "./goalDisplay";
import { GoalCard } from "./InvestmentsShared";
import { ArrivalContext } from "../../../shared/motion/onArrival";
import { computeGoalStats } from "../investmentsUtils";
import type { InvestmentContribution, InvestmentGoal, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

// A paused goal: among running cards, under a veil where only «Resume» and a «⋯» (history, delete) can be used.
// Listed with only paused ones there is no veil: a grey band with a «Paused» chip, the actions still cut to resume / view.

/** Each figure tells whether it was asked to count up. */
const figure = vi.hoisted(() => ({ said: (_: boolean) => {} }));
vi.mock("../../../shared/motion/RollingFigure", () => ({
  RollingFigure: ({ children }: { children: React.ReactNode }) => {
    figure.said(use(ArrivalContext));
    return children;
  },
}));
vi.mock("../../debts/useDebts", () => ({ useDebts: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: "" }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../useInvestments", () => ({ useContributions: () => ({ data: [], isLoading: false }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: undefined }), useCategories: () => ({ data: [] }) }));

const TRIP = {
  id: "trip",
  userId: "u",
  name: "Trip",
  goalType: "targeted",
  targetPeriod: "custom",
  targetAmount: 700,
  totalSaved: 150,
  remaining: 550,
  deadline: new Date(2027, 5, 1),
  isActive: false,
  isCompleted: false,
  createdAt: new Date(2026, 0, 1),
  updatedAt: new Date(2026, 0, 1),
} as unknown as InvestmentGoalWithStats;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function renderCard(goal: InvestmentGoalWithStats, pausedView?: boolean) {
  const spies = { deposit: vi.fn(), withdraw: vi.fn(), edit: vi.fn(), toggle: vi.fn(), history: vi.fn(), remove: vi.fn() };
  const view = render(
    <MemoryRouter>
      <GoalCard
        goal={goal}
        pausedView={pausedView}
        formatCurrency={(n) => `€${n.toFixed(2)}`}
        onViewHistory={spies.history}
        onAddDeposit={spies.deposit}
        onWithdraw={spies.withdraw}
        onDelete={spies.remove}
        onEdit={spies.edit}
        onTogglePause={spies.toggle}
      />
    </MemoryRouter>,
  );
  return { ...view, spies };
}

describe("a paused goal among running ones", () => {
  it("is veiled, and the card under the veil is inert and hidden from the reader", () => {
    const { container } = renderCard(TRIP);
    const veil = screen.getByTestId("goal-paused-veil");
    expect(veil).toHaveAccessibleName("«Trip» — paused");
    expect(within(veil).getByText("Paused")).toBeInTheDocument();
    const inner = container.querySelector("[inert]") as HTMLElement;
    expect(inner).not.toBeNull();
    expect(inner).toHaveAttribute("aria-hidden", "true");
    expect(inner).not.toContainElement(veil);
  });

  it("offers no deposit, withdraw or edit anywhere — not even hidden under the veil", () => {
    const { container } = renderCard(TRIP);
    // Every button the reader can reach is on the veil.
    const reachable = screen.getAllByRole("button");
    const veil = screen.getByTestId("goal-paused-veil");
    for (const button of reachable) expect(veil).toContainElement(button);
    // Under it, nothing that puts money in or takes it out exists at all.
    const inner = container.querySelector("[inert]") as HTMLElement;
    expect(within(inner).queryByText("Add deposit")).toBeNull();
    expect(within(inner).queryByText("Withdraw")).toBeNull();
    // The details sheet (which deposits and edits) is not opened from it either.
    expect(within(inner).getByRole("button", { name: /details/i, hidden: true })).toBeDisabled();
  });

  it("offers only «Resume» on the veil — no «⋯», nothing else", async () => {
    const { spies } = renderCard(TRIP);
    const veil = screen.getByTestId("goal-paused-veil");
    expect(within(veil).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Resume · Trip"]);
    await userEvent.click(within(veil).getByRole("button", { name: "Resume · Trip" }));
    expect(spies.toggle).toHaveBeenCalledWith(TRIP);
    expect(spies.deposit).not.toHaveBeenCalled();
    expect(spies.edit).not.toHaveBeenCalled();
    expect(spies.remove).not.toHaveBeenCalled();
  });
});

describe("a paused goal under the «Paused» filter", () => {
  it("has no veil and nothing inert: the card can be read", () => {
    const { container } = renderCard(TRIP, true);
    expect(screen.queryByTestId("goal-paused-veil")).toBeNull();
    expect(container.querySelector("[inert]")).toBeNull();
    expect(container.querySelector("[aria-hidden=true][class*=cardInner]")).toBeNull();
  });

  it("says it is paused in a grey band with the chip, and offers only resume; the history is in its «⋮»", async () => {
    const { container, spies } = renderCard(TRIP, true);
    expect(screen.getByTestId("goal-paused-chip")).toHaveTextContent("Paused");
    expect(container.querySelector("[data-tone=paused]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Add deposit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(spies.toggle).toHaveBeenCalledWith(TRIP);
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();
    // Its «⋯» has no edit.
    await userEvent.click(screen.getByRole("button", { name: /Trip/, expanded: false }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["History", "Resume", "Delete"]);
    for (const item of screen.getAllByRole("menuitem")) expect(item.querySelector("svg")).not.toBeNull();
    await userEvent.click(screen.getByRole("menuitem", { name: "History" }));
    expect(spies.history).toHaveBeenCalledWith(TRIP);
  });
});

describe("a running goal", () => {
  it("has no veil, no paused chip, and its deposit and edit", async () => {
    const { container, spies } = renderCard({ ...TRIP, isActive: true } as InvestmentGoalWithStats);
    expect(screen.queryByTestId("goal-paused-veil")).toBeNull();
    expect(screen.queryByTestId("goal-paused-chip")).toBeNull();
    expect(container.querySelector("[inert]")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add deposit" }));
    expect(spies.deposit).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Trip", expanded: false }));
    expect(screen.getAllByRole("menuitem").map((i) => [i.textContent, !!i.querySelector("svg")])).toEqual(["History", "Edit", "Pause", "Delete"].map((name) => [name, true]));
  });
});

describe("what a goal says it wants next", () => {
  // €1,200 over the twelve months of 2026; on 10 June €600 is the plan's figure for the month's end.
  const JUNE = new Date(2026, 5, 10);
  const running = (saved: number, more: Partial<InvestmentGoal> = {}, put = new Date(2026, 0, 2)) => {
    vi.useFakeTimers({ now: JUNE, toFake: ["Date"] });
    const goal = { id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, isActive: true, isCompleted: false, createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), deadline: new Date(2026, 11, 31), ...more } as InvestmentGoal;
    return computeGoalStats(goal, [{ id: "c", goalId: "trip", userId: "u", contributionType: "deposit", amount: saved, date: put } as InvestmentContribution]);
  };
  const openSheet = (goal: InvestmentGoalWithStats) =>
    render(<GoalDetailsModal goal={goal} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={vi.fn()} onBack={vi.fn()} onViewHistory={vi.fn()} onAddDeposit={vi.fn()} onWithdraw={vi.fn()} onDelete={vi.fn()} onEdit={vi.fn()} onTogglePause={vi.fn()} />);
  const parts = [{ id: "p1", label: "Hotel", min: 0, max: 1200 }] as InvestmentGoal["parts"];
  afterEach(() => void vi.useRealTimers());

  it("without parts, a line where the others show theirs: €600 − €537.50", () => {
    renderCard(running(537.5));
    expect(screen.getByText("Next step").parentElement).toHaveTextContent("Next step€62.50 by 30 Jun");
    expect(screen.queryByText(/after your deadline|to go by the end/)).toBeNull();
  });

  it("with parts, the same amount as words: on its plan, no month past the deadline is told", () => {
    // Made this June: €1,400 in seven months is €200 each. €110 so far, a rate that would land in 2027.
    const goal = running(110, { parts, targetAmount: 1400, createdAt: new Date(2026, 5, 1) }, new Date(2026, 5, 5));
    expect([goal.status, projectedFinish(goal, JUNE)?.monthsLate]).toEqual(["on_track", 6]);
    const { unmount } = renderCard(goal);
    expect(screen.queryByText("Next step")).toBeNull();
    expect(screen.getByText("€90.00 to go by the end of the month")).toBeInTheDocument();
    expect(screen.queryByText(/after your deadline/)).toBeNull();
    unmount();
    // Its own window says the same.
    openSheet(goal);
    expect(screen.getByText("€90.00 to go by the end of the month")).toBeInTheDocument();
    expect(screen.queryByText(/after your deadline/)).toBeNull();
  });

  it("with this month's share in, it asks nothing more of the month", () => {
    // Made in January to start in June: €200 a month, June's in. Its average since January, €40, would land it late.
    const goal = running(200, { parts, targetAmount: 1400, planFrom: "2026-06-01" }, new Date(2026, 5, 5));
    expect([goal.status, projectedFinish(goal, JUNE)?.monthsLate]).toEqual(["on_track", 24]);
    renderCard(goal);
    expect(screen.queryByText(/to go by the end|after your deadline/)).toBeNull();
  });

  it("in the month of its deadline, it says the day itself", () => {
    // From June to the 20th of it: all of it is June's. €90 since January is €15 a month.
    const goal = running(90, { parts, planFrom: "2026-06-01", deadline: new Date(2026, 5, 20) });
    expect([goal.status, (projectedFinish(goal, JUNE)?.monthsLate ?? 0) > 0]).toEqual(["on_track", true]);
    renderCard(goal);
    expect(screen.getByText("€1110.00 to go by 20 Jun")).toBeInTheDocument();
  });

  it("starting later with nothing in: what it asks a month, and the day it starts in place of the months left", () => {
    const goal = { ...running(0, { planFrom: "2026-09-15" }), lastContributionDate: undefined };
    openSheet(goal);
    expect(screen.getByText("€300.00")).toBeInTheDocument();
    expect(screen.getByText("starts").parentElement).toHaveTextContent("15 Sep");
    expect(screen.queryByText(/^months? left$/)).toBeNull();
  });

  it("behind its plan, the line counts what was missed", () => {
    renderCard(running(200));
    expect(screen.getByText("Next step").parentElement).toHaveTextContent("€400.00 by 30 Jun");
  });

  it("a day of another year says which: €50 a month to the end of 2027, €620 in", () => {
    renderCard(running(620, { deadline: new Date(2027, 11, 31) }));
    expect(screen.getByText("Next step").parentElement).toHaveTextContent("€30.00 by 31 Jan 2027");
  });

  it("paused, it wants nothing", () => {
    renderCard(running(537.5, { isActive: false }), true);
    expect(screen.queryByText("Next step")).toBeNull();
  });
});

describe("arriving with the page", () => {
  const arrivals = (goal: InvestmentGoalWithStats) => {
    const seen: boolean[] = [];
    figure.said = (value) => void seen.push(value);
    render(
      <ArrivalContext value={true}>
        <MemoryRouter>
          <GoalCard goal={goal} formatCurrency={(n) => `€${n}`} onViewHistory={vi.fn()} onAddDeposit={vi.fn()} onWithdraw={vi.fn()} onDelete={vi.fn()} onEdit={vi.fn()} onTogglePause={vi.fn()} />
        </MemoryRouter>
      </ArrivalContext>,
    );
    figure.said = () => {};
    return new Set(seen);
  };

  it("a running goal's figures count up; one under the veil has them still", () => {
    expect(arrivals({ ...TRIP, isActive: true } as InvestmentGoalWithStats)).toEqual(new Set([true]));
    expect(arrivals(TRIP)).toEqual(new Set([false]));
  });
});
