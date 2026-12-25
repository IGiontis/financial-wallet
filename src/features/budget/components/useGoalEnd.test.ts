import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import i18n from "../../../i18n";
import type { GoalEnd, InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { hasMoneyToEnd, useGoalEnd } from "./useGoalEnd";

// What an ended goal says of itself. A trip of 1.200: 1.040 the user's own, 160 paid by Despina.

const store = vi.hoisted(() => ({ transactions: undefined as unknown[] | undefined }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: store.transactions }) }));

const day = new Date(2026, 9, 15, 10);
const ended = (more: Partial<GoalEnd> = {}): GoalEnd => ({ how: "spent", on: "2026-10-15", saved: 1040, spent: 900, contributionIds: ["w"], transactionIds: ["m", "hotel"], tiedIds: ["ferry"], ...more });
const trip = (more: Partial<InvestmentGoalWithStats> = {}) =>
  ({ id: "trip", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, totalSaved: 160, totalCovered: 160, isActive: true, isCompleted: true, percentageReached: 100, ended: ended(), ...more }) as InvestmentGoalWithStats;
const expense = (id: string, amount: number) => ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, date: day, createdAt: day, updatedAt: day }) as Transaction;
const says = (goal: InvestmentGoalWithStats) => renderHook(() => useGoalEnd(goal, (n) => `€${n.toFixed(2)}`)).result.current;

beforeAll(async () => void (await i18n.changeLanguage("en")));
beforeEach(() => {
  store.transactions = undefined;
});

describe("what an ended goal says", () => {
  it("before Transactions are in: the figure kept with it, and what someone else paid — 900 + 160", () => {
    expect(says(trip())).toMatchObject({ back: false, spent: 1060, chip: "✓ Done", account: "You saved €1200.00 and spent €1060.00" });
  });

  it("then its expenses as they stand: one corrected to 850, 70 already written, another trip's left out", () => {
    store.transactions = [expense("hotel", 850), expense("ferry", 70), expense("other", 500)];
    expect(says(trip())?.spent).toBe(850 + 70 + 160);
  });

  it("given back: says how much of the user's own is available again, never the friend's part", () => {
    expect(says(trip({ ended: ended({ how: "back", spent: 0 }) }))).toMatchObject({ back: true, chip: "↩ Didn't happen", account: "You saved €1200.00, €1040.00 went back to available" });
  });

  it("an open goal says nothing", () => {
    expect(says(trip({ ended: undefined }))).toBeUndefined();
  });
});

describe("whether a goal can be asked what became of its money", () => {
  const open = { ended: undefined, totalSaved: 1200, totalCovered: 160 };
  it.each([
    ["a goal with the user's own money in it", trip(open), true],
    ["one already ended", trip(), false],
    ["an empty one", trip({ ...open, totalSaved: 0, totalCovered: 0 }), false],
    ["one only a friend paid into: nothing of the user's to spend", trip({ ...open, totalSaved: 160 }), false],
    ["a recurring investment", trip({ ...open, targetPeriod: "monthly" }), false],
  ])("%s", (_, goal, can) => expect(hasMoneyToEnd(goal)).toBe(can));
});
