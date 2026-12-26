import { describe, it, expect } from "vitest";
import { goalDeletion, goalHolding } from "./goalHolding";
import { computeGoalStats } from "./investmentsUtils";
import { goalHeldTotal, readCheckIns, realDelta, type MoneyAccount } from "../accounts/accountsUtils";
import { isSpending } from "../../shared/utils/moneyModel";
import type { InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";

// The owner's case: 500 from Eurobank handed to Athanasia for the trip, and
// 200 more kept set aside in Revolut. Every figure checked against the cards a
// second way — the sum of what each record does to each card.

const day = new Date(2026, 9, 15);
let n = 0;
const mirror = (amount: number, kind: "deposit" | "withdrawal", accountId?: string, heldBy?: string): Transaction =>
  ({ id: `m${++n}`, userId: "u", type: "investment", amount, categoryId: "", description: "Trip", date: day, createdAt: day, updatedAt: day, isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType: kind, accountId, heldBy }) as Transaction;

const RECORDS = [mirror(500, "deposit", "eurobank", "Athanasia"), mirror(200, "deposit", "revolut")];
const TRIP = { id: "trip", name: "Trip", totalSaved: 700 } as InvestmentGoalWithStats;

const CARDS: MoneyAccount[] = [
  { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
  { id: "revolut", name: "Revolut", kind: "bank" },
];
/** Eurobank 2.000 and Revolut 900, read at `at`. */
const readOn = (at: Date) => readCheckIns([{ id: "c", at: at.toISOString(), amounts: { eurobank: 2000, revolut: 900 } }], CARDS, [])[0];

/** What a list of records does to each card. */
const byCard = (rows: Transaction[]) => {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const d = realDelta(r);
    if (Math.abs(d) < 0.005) continue;
    const k = r.accountId ?? "";
    out[k] = Math.round(((out[k] ?? 0) + d) * 100) / 100;
  }
  // A card whose records cancel has not moved.
  return Object.fromEntries(Object.entries(out).filter(([, v]) => Math.abs(v) >= 0.005));
};

describe("money handed to someone for a goal", () => {
  it("leaves the card it was given from, and is not counted as set aside in the banks", () => {
    expect(byCard(RECORDS)).toEqual({ eurobank: -500 });
    // Set aside in the banks: only Revolut's 200.
    expect(goalHeldTotal(RECORDS)).toBe(200);
    // Not spending — still the goal's.
    expect(RECORDS.some((r) => isSpending(r))).toBe(false);
  });

  it("says who holds what, and what is in your own bank", () => {
    expect(goalHolding(TRIP, RECORDS)).toEqual({ holders: [{ name: "Athanasia", amount: 500, accountId: "eurobank" }], inBanks: 200, inBanksRecorded: 200 });
  });

  it("returned, comes back into a card", () => {
    const returned = mirror(500, "withdrawal", "eurobank", "Athanasia");
    expect(byCard([...RECORDS, returned])).toEqual({});
    expect(goalHolding({ ...TRIP, totalSaved: 200 }, [...RECORDS, returned]).holders).toEqual([]);
  });
});

describe("deleting the goal — given up on", () => {
  it("takes every record back: the 500 returns to Eurobank, the 200 is freed", () => {
    // Read before any of it: 2.000 − 500 = 1.500 and 900, 200 of it aside.
    expect(goalDeletion("trip", CARDS, readOn(new Date(2026, 0, 1)), RECORDS)).toEqual({ cards: [{ accountId: "eurobank", before: 1500, after: 2000 }], spendable: { before: 2200, after: 2900 } });
    // A second way: undoing is the opposite of what the records did.
    expect(byCard(RECORDS)).toEqual({ eurobank: 1500 - 2000 });
  });

  it("read after all of it: no card changes, only the 200 is freed", () => {
    expect(goalDeletion("trip", CARDS, readOn(new Date(2027, 11, 31)), RECORDS)).toEqual({ cards: [{ accountId: "eurobank", before: 2000, after: 2000 }], spendable: { before: 2700, after: 2900 } });
  });

  it("one half before the reading and one after, a record of the main card and a deleted card: each by itself", () => {
    const old = { ...mirror(300, "deposit", "eurobank", "Athanasia"), id: "old", date: new Date(2026, 0, 1), createdAt: new Date(2026, 0, 1) };
    const noCard = { ...mirror(50, "deposit", "eurobank", "Athanasia"), id: "main", accountId: undefined };
    const gone = { ...mirror(70, "deposit", "closed", "Athanasia"), id: "gone" };
    // Of 300 + 500 + 50 out of Eurobank, only 550 left after the reading: 2.000 − 550 = 1.450.
    const out = goalDeletion("trip", CARDS, readOn(new Date(2026, 0, 2)), [old, ...RECORDS, noCard, gone]);
    expect(out).toEqual({ cards: [{ accountId: "eurobank", before: 1450, after: 2000 }, { accountId: "closed" }], spendable: { before: 2150, after: 2900 } });
  });

  it("before any reading there are no balances to speak of", () => {
    expect(goalDeletion("trip", CARDS, undefined, RECORDS)).toEqual({ cards: [{ accountId: "eurobank" }], spendable: undefined });
  });
});

// The owner's second case: a trip of 700, 150 of it his own, and the other 550
// paid by Nikos for the hotel and the flights — no card of his moved.
describe("a part of a goal that someone else paid", () => {
  const own = mirror(150, "deposit", "revolut");
  const covered = { id: "cov", userId: "u", goalId: "trip", amount: 550, contributionType: "deposit" as const, date: day, coveredBy: "Nikos", debtId: "d1", createdAt: day, updatedAt: day };
  const goal = computeGoalStats({ id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetAmount: 700, targetPeriod: "custom", deadline: new Date(2027, 5, 1), isActive: true, isCompleted: false, createdAt: day, updatedAt: day }, [
    { id: "own", userId: "u", goalId: "trip", amount: 150, contributionType: "deposit", date: day, createdAt: day, updatedAt: day },
    covered,
  ]);

  it("counts toward the goal, which reads as funded, and is listed apart", () => {
    expect(goal.totalSaved).toBe(700);
    expect(goal.remaining).toBe(0);
    expect(goal.percentageReached).toBe(100);
    expect(goal.totalCovered).toBe(550);
    expect(goal.covered).toEqual([{ person: "Nikos", amount: 550, debtIds: ["d1"] }]);
  });

  it("keeps every debt of one person who paid twice, under one name however it was typed", () => {
    const twice = computeGoalStats({ id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetAmount: 700, targetPeriod: "custom", deadline: new Date(2027, 5, 1), isActive: true, isCompleted: false, createdAt: day, updatedAt: day }, [
      covered,
      { ...covered, id: "cov2", amount: 100, coveredBy: " nikos ", debtId: "d2" },
    ]);
    expect(twice.covered).toEqual([{ person: "Nikos", amount: 650, debtIds: ["d1", "d2"] }]);
    expect(twice.totalCovered).toBe(650);
  });

  it("is neither in his bank nor held by anyone — only the 150 he put aside is", () => {
    const { holders, inBanks } = goalHolding(goal, [own]);
    expect(holders).toEqual([]);
    expect(inBanks).toBe(150);
    // Reconciled the other way: what the goal holds, less what Nikos paid.
    expect(goal.totalSaved - (goal.totalCovered ?? 0)).toBe(inBanks);
  });
});
