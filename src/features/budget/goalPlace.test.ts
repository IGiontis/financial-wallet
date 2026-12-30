import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvestmentContribution, InvestmentGoal } from "../../shared/types/IndexTypes";
import { goalStartSlices } from "../plannerPage/plannerUtils";
import { computeGoalStats, goalNextStep, goalPlace } from "./investmentsUtils";

// €1,200 made on 20 January 2026 for 10 December 2026: twelve months, €100 each, written out by hand.

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);
const made = { createdAt: day(2026, 1, 20) };
const deadline = day(2026, 12, 10);
const at = (now: Date, collected: number, goal: Pick<InvestmentGoal, "createdAt" | "planFrom"> = made) => goalPlace(goal, 1200, collected, deadline, now);

describe("where a goal should be by now", () => {
  it("asks nothing in the month it is made: a new goal is not behind", () => {
    expect(at(day(2026, 1, 20), 0)).toEqual({ should: 100, gap: 0, collected: 0 });
    expect(at(day(2026, 1, 31), 0).gap).toBe(0);
    expect(at(day(2026, 2, 1), 0)).toEqual({ should: 100, gap: -100, collected: 0 });
  });

  it("halfway it should have half, with this month's share still to come", () => {
    const july = day(2026, 7, 15);
    expect(at(july, 480)).toEqual({ should: 600, gap: -120, collected: 480 });
    for (const collected of [600, 650, 700]) expect(at(july, collected)).toEqual({ should: 700, gap: 0, collected });
    expect(at(july, 820)).toEqual({ should: 700, gap: 120, collected: 820 });
  });

  it("this month's share, put in as asked, never makes it ahead", () => {
    for (let month = 1; month <= 12; month++) {
      expect(at(day(2026, month, 28), 100 * (month - 1)).gap).toBe(0);
      expect(at(day(2026, month, 28), 100 * month).gap).toBe(0);
      expect(at(day(2026, month, 28), 100 * month + 0.01).gap).toBe(0.01);
      if (month > 1) expect(at(day(2026, month, 28), 100 * (month - 1) - 0.01).gap).toBe(-0.01);
    }
  });

  it("starting later, it is not behind before its first month, and is level from there", () => {
    const later = { ...made, planFrom: "2026-09-15" };
    expect(at(day(2026, 7, 15), 0, later)).toEqual({ should: 0, gap: 0, collected: 0 });
    expect(at(day(2026, 9, 1), 0, later)).toEqual({ should: 300, gap: 0, collected: 0 });
    expect(at(day(2026, 11, 1), 500, later)).toEqual({ should: 600, gap: -100, collected: 500 });
  });

  it("past its deadline, or with one before its start, it should have it all", () => {
    expect(at(day(2027, 3, 1), 900)).toEqual({ should: 1200, gap: -300, collected: 900 });
    expect(goalPlace({ createdAt: day(2026, 5, 1) }, 1200, 900, day(2026, 2, 1), day(2026, 5, 2))).toEqual({ should: 1200, gap: 0, collected: 900 });
    expect(goalPlace({ createdAt: day(2026, 5, 1) }, 1200, 900, day(2026, 2, 1), day(2026, 6, 2)).gap).toBe(-300);
  });

  it("any goal, against its slices added up one by one", () => {
    let seed = 7;
    const pick = (to: number) => (seed = (seed * 48271) % 2147483647) % to;
    for (let i = 0; i < 3000; i++) {
      const target = 1 + pick(2_000_000) / 100;
      const [start, length, gone] = [pick(24), 1 + pick(40), pick(45)];
      const collected = Math.round(pick(Math.round(target * 100))) / 100;
      const place = goalPlace({ createdAt: day(2025, 1 + start, 1 + pick(28)) }, target, collected, day(2025, start + length, 5), day(2025, 1 + start + gone, 1 + pick(28)));
      let [due, soon] = [0, 0];
      for (let month = 0; month < length; month++) {
        if (month < gone) due += target / length;
        if (month <= gone) soon += target / length;
      }
      const expected = collected < due - 0.005 ? collected - due : Math.max(collected - soon, 0);
      expect(Math.abs(place.gap - expected)).toBeLessThan(0.011);
    }
  });
});

describe("what to put in next", () => {
  afterEach(() => void vi.useRealTimers());
  /** The goal as the app counts it on that day, with one deposit of what it has. */
  const step = (now: Date, saved: number, more: Partial<InvestmentGoal> = {}) => {
    vi.useFakeTimers({ now });
    const goal = { id: "g", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, isActive: true, isCompleted: false, createdAt: made.createdAt, updatedAt: made.createdAt, deadline, ...more } as InvestmentGoal;
    const rows = saved ? [{ id: "c", goalId: "g", userId: "u", contributionType: "deposit", amount: saved, date: goal.createdAt } as InvestmentContribution] : [];
    return goalNextStep(computeGoalStats(goal, rows), now);
  };

  it("up to this month's end on the plan: €100 a month, €600 due by the end of June", () => {
    expect(step(day(2026, 6, 10), 500)).toEqual({ amount: 100, by: day(2026, 6, 30) });
    expect(step(day(2026, 6, 10), 537.5)).toEqual({ amount: 62.5, by: day(2026, 6, 30) });
    // Behind: the months missed are in it too.
    expect(step(day(2026, 6, 30), 250)).toEqual({ amount: 350, by: day(2026, 6, 30) });
  });

  it("this month's share in, or more: the first month not reached yet", () => {
    expect(step(day(2026, 6, 10), 600)).toEqual({ amount: 100, by: day(2026, 7, 31) });
    expect(step(day(2026, 6, 10), 850)).toEqual({ amount: 50, by: day(2026, 9, 30) });
  });

  it("the last one is by the deadline itself, not its month's end", () => {
    expect(step(day(2026, 12, 3), 1100)).toEqual({ amount: 100, by: deadline });
    expect(step(day(2026, 11, 3), 1150)).toEqual({ amount: 50, by: deadline });
  });

  it("over the turn of the year, and starting later than it was made", () => {
    const long = { deadline: day(2027, 3, 31), createdAt: day(2026, 12, 1), targetAmount: 400 };
    expect(step(day(2026, 12, 29), 100, long)).toEqual({ amount: 100, by: day(2027, 1, 31) });
    // September to December, €300 each: in July the first is September's.
    expect(step(day(2026, 7, 15), 0, { planFrom: "2026-09-15" })).toEqual({ amount: 300, by: day(2026, 9, 30) });
  });

  it("nothing for one full, past its deadline or without one", () => {
    expect(step(day(2026, 6, 10), 1200)).toBeUndefined();
    expect(step(day(2026, 12, 11), 900)).toBeUndefined();
    expect(step(day(2026, 6, 10), 100, { deadline: undefined })).toBeUndefined();
    expect(step(day(2026, 6, 10), 100, { goalType: "open_ended", targetAmount: undefined, deadline: undefined })).toBeUndefined();
  });

  it("a monthly goal: what is still wanted by this month's end", () => {
    const monthly = { targetPeriod: "monthly", targetAmount: 100, deadline: undefined, createdAt: day(2026, 6, 1) } as Partial<InvestmentGoal>;
    expect(step(day(2026, 6, 10), 40, monthly)).toEqual({ amount: 60, by: day(2026, 6, 30) });
    expect(step(day(2026, 6, 10), 100, monthly)).toBeUndefined();
  });

  it("put in each time as told, any goal is never behind and ends exactly on its target", () => {
    let seed = 11;
    const pick = (to: number) => (seed = (seed * 48271) % 2147483647) % to;
    for (let i = 0; i < 60; i++) {
      const target = 1 + pick(500_000) / 100;
      const [start, length] = [pick(24), 1 + pick(18)];
      const more = { targetAmount: target, createdAt: day(2025, 1 + start, 1 + pick(28)), deadline: day(2025, start + length, 28) };
      let cents = 0;
      for (let month = 0; month < length; month++) {
        const now = day(2025, 1 + start + month, 28);
        const next = step(now, cents / 100, more);
        if (next && next.by <= new Date(now.getFullYear(), now.getMonth() + 1, 0)) cents += Math.round(next.amount * 100);
        expect(goalPlace(more, target, cents / 100, more.deadline, now).gap).toBeGreaterThanOrEqual(0);
      }
      expect(cents).toBe(Math.round(target * 100));
    }
  });
});

describe("what a goal that starts later asks a month", () => {
  afterEach(() => void vi.useRealTimers());
  const on = (now: Date, saved: number, planFrom?: string) => {
    vi.useFakeTimers({ now });
    const goal = { id: "g", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, isActive: true, isCompleted: false, createdAt: made.createdAt, updatedAt: made.createdAt, deadline, planFrom } as InvestmentGoal;
    return computeGoalStats(goal, saved ? [{ id: "c", goalId: "g", userId: "u", contributionType: "deposit", amount: saved, date: made.createdAt } as InvestmentContribution] : []);
  };

  it("counts from its start, September to December, not from July", () => {
    const july = day(2026, 7, 15);
    expect(on(july, 0, "2026-09-15").monthlyRequired).toBe(300);
    expect(on(july, 200, "2026-09-15").monthlyRequired).toBe(250);
    // Without a start, July to December: six months.
    expect(on(july, 0).monthlyRequired).toBe(200);
  });

  it("from the start on, from the month it is", () => {
    expect(on(day(2026, 9, 15), 0, "2026-09-15").monthlyRequired).toBe(300);
    expect(on(day(2026, 11, 2), 600, "2026-09-15").monthlyRequired).toBe(300);
  });

  it("is what the Planner sets aside, month by month, and they add up to what is left", () => {
    for (const saved of [0, 100.1, 333.33, 777.77]) {
      const goal = on(day(2026, 7, 15), saved, "2026-09-15");
      const slices = goalStartSlices(goal, day(2026, 7, 15), day(2026, 12, 31), day(2026, 7, 15))!.map((s) => s.amount);
      expect(slices.slice(1)).toEqual(slices.slice(1).map(() => goal.monthlyRequired));
      expect(slices).toHaveLength(4);
      expect(slices.reduce((sum, amount) => sum + Math.round(amount * 100), 0)).toBe(120_000 - Math.round(saved * 100));
    }
  });
});

describe("the sign on the goal says the same", () => {
  beforeEach(() => void vi.useFakeTimers({ now: day(2026, 7, 15) }));
  afterEach(() => void vi.useRealTimers());

  const goal = (over: Partial<InvestmentGoal> = {}): InvestmentGoal =>
    ({ id: "g", userId: "u", name: "Σίφνος", goalType: "targeted", targetAmount: 1200, deadline, isActive: true, isCompleted: false, ...made, updatedAt: made.createdAt, ...over }) as InvestmentGoal;
  const put = (amount: number, date = day(2026, 3, 3)): InvestmentContribution => ({ id: `${amount}`, userId: "u", goalId: "g", amount, contributionType: "deposit", date, createdAt: date }) as InvestmentContribution;

  it.each([
    [480, "behind", -120],
    [600, "on_track", 0],
    [820, "ahead", 120],
  ] as const)("%s € collected: %s", (amount, status, gap) => {
    expect(computeGoalStats(goal(), [put(amount)])).toMatchObject({ status, place: { gap, collected: amount } });
  });

  it("what it put in this month counts: 500 before and 100 now is on track", () => {
    expect(computeGoalStats(goal(), [put(500), put(100, day(2026, 7, 2))]).status).toBe("on_track");
  });

  it("made today with nothing in it, it has not started; its first euro puts it on track, and taken back it has not again", () => {
    const fresh = goal({ createdAt: day(2026, 7, 15) });
    expect(computeGoalStats(fresh, []).status).toBe("not_started");
    expect(computeGoalStats(fresh, [put(1, day(2026, 7, 15))]).status).toBe("on_track");
    expect(computeGoalStats(fresh, [put(50, day(2026, 7, 15)), { ...put(50, day(2026, 7, 15)), id: "out", contributionType: "withdrawal" }]).status).toBe("not_started");
    // Months gone by with nothing in it: late, not new.
    expect(computeGoalStats(goal(), []).status).toBe("behind");
  });

  it("no place for one that is full, or has no deadline", () => {
    expect(computeGoalStats(goal(), [put(1200)]).place).toBeUndefined();
    expect(computeGoalStats(goal({ deadline: undefined }), [put(100)]).place).toBeUndefined();
  });
});
