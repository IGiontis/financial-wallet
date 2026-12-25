import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { ASK_AFTER_MS, GoalFilled } from "./GoalFilled";
import { announceSaved } from "../../../shared/feedback/saveFeedback";
import { PUT_ASIDE } from "../goalCategory";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

// The question opens by itself only for a goal a save on this device just filled.

const list = vi.hoisted(() => ({ goals: [] as unknown[], asked: vi.fn() }));
vi.mock("../useInvestments", () => ({ useInvestmentGoals: (options: unknown) => (list.asked(options), { data: list.goals }) }));
vi.mock("./GoalEndModal", () => ({ default: ({ goal }: { goal: { name: string } }) => <p>what of {goal.name}?</p> }));

const goal = (saved: number, more: Partial<InvestmentGoalWithStats> = {}) =>
  ({ id: "trip", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 700, totalSaved: saved, isCompleted: saved >= 700, isActive: true, ...more }) as InvestmentGoalWithStats;

beforeEach(() => {
  vi.useFakeTimers();
  list.goals = [goal(500)];
});
afterEach(() => {
  vi.useRealTimers();
  document.querySelectorAll(".modal").forEach((el) => el.remove());
});

const asks = () => screen.queryByText("what of Trip?");
const wait = async (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
function start() {
  const view = render(<GoalFilled />);
  return (next: InvestmentGoalWithStats) => {
    list.goals = [next];
    view.rerender(<GoalFilled />);
  };
}

describe("a goal just filled", () => {
  it("is asked about once the dialog has gone and its card has played — and nothing is read for it", async () => {
    const now = start();
    expect(list.asked).toHaveBeenCalledWith({ fetch: false });
    const dialog = document.body.appendChild(Object.assign(document.createElement("div"), { className: "modal show" }));
    now(goal(700));
    act(() => announceSaved("investmentContributions", "trip"));
    await wait(ASK_AFTER_MS * 3);
    expect(asks()).toBeNull();
    dialog.remove();
    await wait(ASK_AFTER_MS + 400);
    expect(asks()).toBeInTheDocument();
  });

  it("whichever comes first, the save or the list — and when its amount was lowered to what is in it", async () => {
    const now = start();
    act(() => announceSaved("investmentGoals", "trip"));
    now(goal(700));
    await wait(ASK_AFTER_MS + 400);
    expect(asks()).toBeInTheDocument();
  });

  it.each<[string, InvestmentGoalWithStats, boolean]>([
    ["filled on another device", goal(700), false],
    ["still not full", goal(650), true],
    ["filled by someone else's money alone", goal(700, { totalCovered: 700 }), true],
    ["a monthly one", goal(700, { targetPeriod: "monthly" }), true],
    ["kept for a time of need", goal(700, { categoryId: PUT_ASIDE }), true],
    ["ended already", goal(700, { ended: { how: "back", on: "2026-12-01", saved: 700, spent: 0, contributionIds: [], transactionIds: [] } }), true],
  ])("not asked: %s", async (_why, next, savedHere) => {
    const now = start();
    now(next);
    if (savedHere) act(() => announceSaved("investmentContributions", "trip"));
    await wait(ASK_AFTER_MS * 3);
    expect(asks()).toBeNull();
  });

  it("not asked of one that was full when the page opened", async () => {
    list.goals = [goal(700)];
    start();
    act(() => announceSaved("investmentGoals", "trip"));
    await wait(ASK_AFTER_MS * 3);
    expect(asks()).toBeNull();
  });
});
