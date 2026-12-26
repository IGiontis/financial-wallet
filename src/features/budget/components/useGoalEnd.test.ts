import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import i18n from "../../../i18n";
import type { GoalEnd, InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { PUT_ASIDE } from "../goalCategory";
import { hasMoneyToEnd, isCushion, spentCount, useGoalEnd, useGoalSpending } from "./useGoalEnd";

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

  it("40 of it lost for good: 40 and the friend's 160 spent, 1.000 available again, 1.200 in all", () => {
    store.transactions = [{ ...expense("hotel", 40), fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 40 }];
    const account = says(trip({ spentSoFar: 40, ended: ended({ how: "back", saved: 1000, spent: 0, tiedIds: [] }) }))?.account;
    expect(account?.match(/€[\d.]+\d/g)).toEqual(["€1200.00", "€200.00", "€1000.00"]);
  });

  it("an open goal says nothing", () => {
    expect(says(trip({ ended: undefined }))).toBeUndefined();
  });
});

describe("whether a goal can be asked what became of its money", () => {
  const open = { ended: undefined, totalSaved: 1200, totalCovered: 160 };
  it.each([
    ["a goal with the user's own money in it", trip(open), true],
    ["one that spent all of it", trip({ ...open, totalSaved: 160, spentSoFar: 1040 }), true],
    ["one already ended", trip(), false],
    ["an empty one", trip({ ...open, totalSaved: 0, totalCovered: 0 }), false],
    ["one only a friend paid into: nothing of the user's to spend", trip({ ...open, totalSaved: 160 }), false],
    ["a recurring investment", trip({ ...open, targetPeriod: "monthly" }), false],
  ])("%s", (_, goal, can) => expect(hasMoneyToEnd(goal)).toBe(can));
});

describe("what a goal still open says of its spending", () => {
  const says = (goal: InvestmentGoalWithStats) => renderHook(() => useGoalSpending(goal, (n) => `€${n.toFixed(2)}`)).result.current;
  // 1.040 the user's own and 160 of Despina's: 340,40 of the 1.040 spent, 699,60 left.
  const going = (more: Partial<InvestmentGoalWithStats> = {}) => trip({ ended: undefined, totalSaved: 859.6, totalCovered: 160, spentSoFar: 340.4, covered: [{ person: "Despina", amount: 160, debtIds: ["d1", "d2"] }], ...more });
  const mine = { ...expense("hotel", 400), fromGoalId: "trip", fromGoalAmount: 340.4 };

  it("before Transactions are in: what its own records know, and no count", () => {
    expect(says(going())).toMatchObject({ full: true, chip: "Collected ✓", detail: undefined, spent: 500.4, left: 699.6 });
  });

  it("then its expenses whole, with what someone else paid: 400 + 160, three payments", () => {
    store.transactions = [mine, expense("other", 50)];
    expect(says(going())).toMatchObject({ detail: "3 expenses so far", spent: 560, line: "You spent €560.00 · €699.60 left" });
    expect(spentCount(going(), [mine])).toBe(3);
  });

  it("not full yet: one line, no chip of its own; with nothing spent, nothing", () => {
    store.transactions = [mine];
    const early = going({ isCompleted: false, covered: undefined, totalCovered: 0, totalSaved: 699.6 });
    expect(says(early)).toMatchObject({ full: false, chip: undefined, title: "You spent €400.00 · €699.60 left", detail: undefined });
    expect(says({ ...early, spentSoFar: undefined })).toBeUndefined();
  });

  it.each([
    ["ended", trip()],
    ["a recurring one", going({ targetPeriod: "monthly" })],
    ["filled by a friend alone", going({ totalSaved: 160, spentSoFar: undefined })],
  ])("nothing of %s", (_, goal) => expect(says(goal)).toBeUndefined());

  it("kept for a time of need: ready, refilling after some was taken, ordinary until it first fills", () => {
    const rainy = (more: Partial<InvestmentGoalWithStats>) => going({ categoryId: PUT_ASIDE, totalCovered: 0, covered: undefined, spentSoFar: undefined, totalDeposited: 1200, totalWithdrawn: 0, totalSaved: 1200, ...more });
    expect(says(rainy({}))).toMatchObject({ cushion: true, full: true, chip: "🛟 Ready" });
    expect(says(rainy({ isCompleted: false, totalWithdrawn: 200.5, totalSaved: 999.5, remaining: 200.5 }))).toMatchObject({ cushion: true, full: false, chip: "Refilling", title: "€200.50 missing to be full again" });
    expect(says(rainy({ isCompleted: false, totalDeposited: 600, totalSaved: 600, remaining: 600 }))).toBeUndefined();
    expect([isCushion(rainy({})), isCushion(rainy({ ended: ended() })), isCushion(going())]).toEqual([true, false, false]);
  });
});

describe("a goal whose money went elsewhere", () => {
  // 1.040 of the user's own: 900 to Nikos, 140 free again.
  const moved = ended({ how: "moved", spent: 0, tiedIds: [], transactionIds: ["w", "debtpay_p"], to: { kind: "debt", id: "n", name: "Nikos", amount: 900, paymentId: "p" } });

  it("says where it went, and what of it is available", () => {
    expect(says(trip({ ended: moved, totalCovered: 0, totalSaved: 0 }))).toMatchObject({
      back: false,
      spent: 0,
      chip: "↪ Went elsewhere",
      box: { key: "goalEnd.boxMoved", amount: 900 },
    });
    expect(says(trip({ ended: moved }))?.account).toContain("€900.00 went to “Nikos”, €140.00 went back to available");
  });

  it("the repayment's own row is not something the goal bought", () => {
    store.transactions = [{ ...expense("debtpay_p", 900), fromGoalId: "trip", fromGoalAmount: 900 }];
    expect(says(trip({ ended: moved, totalCovered: 0 }))?.spent).toBe(0);
  });

  it("spent from first: done, with what was spent and where the rest went", () => {
    store.transactions = [{ ...expense("hotel", 230), fromGoalId: "trip", fromGoalAmount: 200 }];
    const end = says(trip({ ended: moved, totalCovered: 0 }));
    expect(end).toMatchObject({ spent: 230, chip: "✓ Done", box: { key: "goalEnd.boxSpent", amount: 230 } });
    expect(end?.account).toMatch(/spent €230\.00, €900\.00 went to “Nikos”/);
  });
});
