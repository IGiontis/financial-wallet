import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { computeGoalStats } from "../budget/investmentsUtils";
import { goalSpendRecords } from "../budget/goalEnd";
import { goalMonthlyNeed, goalMonthlyTarget } from "./plannerUtils";
import { round2 } from "../../shared/utils/rounding";
import type { InvestmentContribution, InvestmentGoal } from "../../shared/types/IndexTypes";

// A trip of 1.200 for June: 800 put together, 180 of them given for a hotel
// before it is full. Paying is not taking money back: what the goal still asks,
// this month and every one after it, is the same to the cent.

const NOW = new Date(2026, 11, 26, 12);
beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

const goal = { id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, deadline: new Date(2027, 5, 30), isActive: true, isCompleted: false, createdAt: new Date(2026, 6, 1), updatedAt: NOW } as InvestmentGoal;
const deposit = (id: string, amount: number, date: Date) => ({ id, userId: "u", goalId: "trip", amount, contributionType: "deposit", date, createdAt: date, updatedAt: date }) as InvestmentContribution;
const WORDS = { spent: "Spent", back: "Back", fromGoal: "From the goal" };

/** The goal before and after paying `amount`, through the records the app writes. */
function pay(amount: number, deposits: InvestmentContribution[], on = NOW) {
  const before = computeGoalStats(goal, deposits);
  let n = 0;
  const { contributions } = goalSpendRecords(before, [], { how: "spent", date: on, amount, categoryId: "travel", description: "Hotel" }, WORDS, () => `n${++n}`);
  const after = computeGoalStats(goal, [...deposits, ...contributions.map(({ id, data }) => ({ ...data, id, userId: "u", createdAt: on, updatedAt: on }) as InvestmentContribution)]);
  return { before, after };
}
const asks = (stats: ReturnType<typeof computeGoalStats>) => ({
  remaining: stats.remaining,
  thisMonth: goalMonthlyNeed(stats, NOW),
  everyMonth: goalMonthlyTarget(stats, NOW),
  status: stats.status,
  percent: stats.percentageReached,
});

describe("a goal that pays something before it is full", () => {
  const old = [deposit("a", 500, new Date(2026, 8, 5)), deposit("b", 300, new Date(2026, 10, 5))];

  it("800 put together, 180 given: 620 in it, 400 still missing of the 1.200", () => {
    const { after } = pay(180, old);
    expect([after.totalSaved, after.spentSoFar, after.remaining]).toEqual([620, 180, 400]);
    expect(round2(after.totalSaved + after.spentSoFar! + after.remaining!)).toBe(1200);
    // 400 over December to June, seven months.
    expect(round2(goalMonthlyNeed(after, NOW) + 6 * goalMonthlyTarget(after, NOW))).toBe(400);
  });

  it.each([
    ["nothing put in this month", old],
    ["some put in this month", [...old, deposit("c", 40.35, new Date(2026, 11, 3))]],
    ["more than the month asks", [...old, deposit("c", 210.1, new Date(2026, 11, 3))]],
  ])("asks the same as before: %s", (_, deposits) => {
    for (const amount of [0.01, 180, 333.33, 800])
      for (const on of [NOW, new Date(2026, 10, 20)]) {
        const { before, after } = pay(amount, deposits, on);
        expect(asks(after)).toEqual(asks(before));
        expect(after.totalSaved).toBe(round2(before.totalSaved - amount));
      }
  });

  it("a hotel dearer than what is in it: the goal pays its 800, never more", () => {
    const { after } = pay(950, old);
    expect([after.totalSaved, after.spentSoFar, after.remaining]).toEqual([0, 800, 400]);
  });
});
