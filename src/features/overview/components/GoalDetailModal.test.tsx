import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import i18n from "../../../i18n";
import type { InvestmentContribution, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { SKELETON_MAX_MS } from "../../../shared/hooks/usePageLoad";
import GoalDetailModal from "./GoalDetailModal";

// One goal, read only: where it stands by its kind, its last moves, and the way to its page.

const query = vi.hoisted(() => ({ data: undefined as unknown[] | undefined }));
vi.mock("../../budget/useInvestments", () => ({ useContributions: () => ({ data: query.data }) }));

const NOW = new Date(2026, 8, 15);
const money = (n: number) => `€${n.toFixed(2)}`;

// 1,000 by December, 400 in, from June.
const trip = (over: Partial<InvestmentGoalWithStats> = {}): InvestmentGoalWithStats => ({
  id: "trip",
  userId: "u1",
  name: "Trip",
  icon: "✈️",
  goalType: "targeted",
  targetAmount: 1000,
  deadline: new Date(2026, 11, 20),
  isActive: true,
  isCompleted: false,
  createdAt: new Date(2026, 5, 1),
  updatedAt: new Date(2026, 5, 1),
  totalDeposited: 400,
  totalWithdrawn: 0,
  totalSaved: 400,
  percentageReached: 40,
  remaining: 600,
  status: "on_track",
  contributionCount: 1,
  withdrawalCount: 0,
  ...over,
});
const move = (day: number, amount: number, contributionType: "deposit" | "withdrawal" = "deposit") =>
  ({ id: `m${day}`, userId: "u1", goalId: "trip", amount, contributionType, date: new Date(2026, 7, day), createdAt: NOW, updatedAt: NOW }) as InvestmentContribution;

const onClose = vi.fn();
const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const open = (goal: InvestmentGoalWithStats) =>
  render(
    <MemoryRouter>
      <GoalDetailModal goal={goal} formatCurrency={money} onClose={onClose} />
      <Where />
    </MemoryRouter>,
  );
const moves = () => screen.queryAllByText(/^\d+ Aug 2026$/).map((d) => d.parentElement?.textContent);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  query.data = [];
  onClose.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => vi.useRealTimers());

describe("a goal with a deadline", () => {
  it("how far along it is, from when to when", () => {
    open(trip());
    expect(screen.getByText("On track")).toBeInTheDocument();
    expect(screen.getByText("€400.00").parentElement).toHaveTextContent("€400.00 of €1000.00 saved");
    expect(screen.getByText("Started 1 Jun 2026")).toBeInTheDocument();
    expect(screen.getByText("Deadline 20 Dec 2026")).toBeInTheDocument();
    expect(document.querySelector<HTMLElement>("[class*=timelineFill]")!.style.width).toBe("40%");
  });

  it("past its target the line stops at the end", () => {
    open(trip({ totalSaved: 1200, percentageReached: 120, remaining: 0, status: "completed" }));
    expect(document.querySelector<HTMLElement>("[class*=timelineFill]")!.style.width).toBe("100%");
    expect(screen.getByText("🎉 Goal reached!")).toBeInTheDocument();
    expect(screen.queryByText(/At this pace/)).toBeNull();
  });

  // 400 in the three months since June is 133.33 a month: 533 with September, 667, 800, 933 with December, past 1,000 in January.
  it("late at this pace: the month it would end, and that it is after the deadline", () => {
    open(trip({ totalSaved: 400, currentPeriodSaved: 0, status: "behind" }));
    expect(screen.getByText("Behind")).toBeInTheDocument();
    expect(screen.getByText(/^At this pace you'll reach it by January 2027, after your deadline\./)).toBeInTheDocument();
  });

  // 900 in three months is 300 a month: the last 100 is in this month.
  it("in time at this pace: the month, before the deadline", () => {
    open(trip({ totalSaved: 900, percentageReached: 90, remaining: 100, status: "ahead" }));
    expect(screen.getByText("Ahead")).toBeInTheDocument();
    expect(screen.getByText(/^At this pace you'll reach it by September 2026 — ahead of your deadline\.$/)).toBeInTheDocument();
  });

  it("with nothing in, there is no pace to speak of", () => {
    open(trip({ totalSaved: 0, totalDeposited: 0, percentageReached: 0, remaining: 1000 }));
    expect(screen.getByText("Add a deposit to see a projection.")).toBeInTheDocument();
  });
});

describe("one that repeats", () => {
  const monthly = (over: Partial<InvestmentGoalWithStats> = {}) =>
    trip({ targetPeriod: "monthly", targetAmount: 200, deadline: undefined, currentPeriodSaved: 150, monthlyRequired: 250, totalSaved: 1950, status: "behind", ...over });

  it("this month's money, what it asks, and what past months still owe", () => {
    open(monthly({ arrears: 100 }));
    expect(screen.getByText("This month").parentElement).toHaveTextContent("This month€150.00");
    expect(screen.getByText("Monthly needed").parentElement).toHaveTextContent("Monthly needed€250.00");
    expect(screen.getByText("Remaining").parentElement).toHaveTextContent("Remaining€100.00");
    expect(screen.getByText("€1950.00 set aside overall")).toBeInTheDocument();
    expect(screen.queryByText(/^Deadline/)).toBeNull();
  });

  it("by the year, with nothing owed: the year's own words and no «remaining»", () => {
    open(monthly({ targetPeriod: "yearly", monthlyRequired: undefined, yearlyRequired: 1200, periodSurplus: 30, status: "ahead" }));
    expect(screen.getByText("This year").parentElement).toHaveTextContent("€150.00");
    expect(screen.getByText("€1200.00")).toBeInTheDocument();
    expect(screen.getByText("€30.00")).toBeInTheDocument();
    expect(screen.queryByText("Remaining")).toBeNull();
  });
});

it("one with no target: what is in it", () => {
  open(trip({ goalType: "open_ended", targetAmount: undefined, deadline: undefined, status: undefined }));
  expect(screen.getByText("€400.00")).toBeInTheDocument();
  expect(screen.getByText("No fixed target amount")).toBeInTheDocument();
});

describe("its last moves", () => {
  it("the latest six, newest first, money out with a minus", () => {
    query.data = [move(3, 30), move(1, 10), move(20, 200, "withdrawal"), move(7, 70), move(5, 50), move(28, 280), move(12, 120)];
    open(trip());
    expect(moves()).toEqual(["28 Aug 2026+€280.00", "20 Aug 2026−€200.00", "12 Aug 2026+€120.00", "7 Aug 2026+€70.00", "5 Aug 2026+€50.00", "3 Aug 2026+€30.00"]);
  });

  it("none, once that is known", () => {
    open(trip());
    expect(screen.getByText("No contributions yet.")).toBeInTheDocument();
  });

  it("not yet known: never «none» — the skeleton, then a quiet line, then the moves when they come", async () => {
    query.data = undefined;
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { rerender } = open(trip());
    expect(screen.queryByText("No contributions yet.")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(SKELETON_MAX_MS + 100));
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("No contributions yet.")).toBeNull();
    query.data = [move(3, 30)];
    rerender(
      <MemoryRouter>
        <GoalDetailModal goal={trip()} formatCurrency={money} onClose={onClose} />
        <Where />
      </MemoryRouter>,
    );
    expect(moves()).toEqual(["3 Aug 2026+€30.00"]);
  });
});

describe("«Manage»", () => {
  it.each([
    ["a goal", trip(), "/goals"],
    ["one that repeats", trip({ targetPeriod: "monthly", deadline: undefined }), "/investments"],
    ["one with no target", trip({ goalType: "open_ended", targetAmount: undefined, deadline: undefined }), "/investments"],
  ])("%s: closes, and goes to its page", async (_what, goal, path) => {
    open(goal);
    await userEvent.click(screen.getByRole("button", { name: "Manage" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("where")).toHaveTextContent(path);
  });
});
