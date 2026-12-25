import { describe, it, expect } from "vitest";
import { goalEndRecords, goalPots, payableExpenses, goalSpent, type GoalEndAnswer } from "./goalEnd";
import { computeGoalStats } from "./investmentsUtils";
import { goalHeadline } from "./components/goalDisplay";
import { goalHeldTotal, realDelta } from "../accounts/accountsUtils";
import { balanceDelta } from "../../shared/utils/balance";
import { isEarning, isSpending, sumGoalPaid } from "../../shared/utils/moneyModel";
import type { InvestmentContribution, InvestmentGoal, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";

// The owner's trip: 500 from Eurobank handed to Athanasia, 200 more kept in
// Revolut — 700 of 700. Every ending is reconciled from the cards' side: what
// each record does to each card, what stays set aside, what the month spent.

const day = new Date(2026, 9, 15);
const end = new Date(2026, 9, 20);
let n = 0;
const mirror = (amount: number, kind: "deposit" | "withdrawal", accountId?: string, heldBy?: string): Transaction =>
  ({ id: `m${++n}`, userId: "u", type: "investment", amount, categoryId: "", description: "Trip", date: day, createdAt: day, updatedAt: day, isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType: kind, accountId, heldBy }) as Transaction;
const expense = (id: string, amount: number, accountId: string, more: Partial<Transaction> = {}): Transaction =>
  ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, date: day, createdAt: day, updatedAt: day, accountId, ...more }) as Transaction;

const RECORDS = [mirror(500, "deposit", "eurobank", "Athanasia"), mirror(200, "deposit", "revolut")];
const TRIP = { id: "trip", name: "Trip", totalSaved: 700 } as InvestmentGoalWithStats;
const WORDS = { spent: "Spent", back: "Back", fromGoal: "From the goal" };
const round2 = (x: number) => Math.round(x * 100) / 100;
const total = (list: number[]) => round2(list.reduce((s, x) => s + x, 0));

/** Runs an ending and gives every record as Transactions would then hold them. */
function run(answer: GoalEndAnswer, before: Transaction[] = RECORDS, goal: InvestmentGoalWithStats = TRIP) {
  let ids = 0;
  const out = goalEndRecords(goal, before, answer, WORDS, () => `new-${++ids}`);
  const written = out.transactions.map(({ id, data }) => ({ ...data, id, userId: "u", createdAt: end, updatedAt: end }) as Transaction);
  const ties = new Map(out.ties.map(({ id, ...tie }) => [id, tie]));
  const all = [...before.map((tx) => ({ ...tx, ...ties.get(tx.id) })), ...written];
  return { ...out, written, all };
}
const byCard = (rows: Transaction[]) => {
  const cards: Record<string, number> = {};
  for (const r of rows) cards[r.accountId ?? ""] = round2((cards[r.accountId ?? ""] ?? 0) + realDelta(r));
  return Object.fromEntries(Object.entries(cards).filter(([, v]) => Math.abs(v) > 0.004));
};
const spending = (rows: Transaction[]) => total(rows.filter((r) => isSpending(r)).map((r) => r.amount));

/** True of every ending: all of it out, nothing left aside, nothing earned, and exactly what was written is named. */
function expectWhole({ all, contributions, transactions, ended }: ReturnType<typeof run>, own: number) {
  expect(total(contributions.map((c) => c.data.amount))).toBe(own);
  expect(contributions.every((c) => c.data.contributionType === "withdrawal" && c.data.amount > 0)).toBe(true);
  expect(goalHeldTotal(all)).toBe(0);
  expect(all.some((r) => isEarning(r))).toBe(false);
  expect(ended.saved).toBe(own);
  expect([ended.contributionIds, ended.transactionIds]).toEqual([contributions.map((c) => c.id), transactions.map((r) => r.id)]);
  // What an expense says a goal paid is what the withdrawals naming it took out.
  for (const e of all.filter((r) => r.fromGoalId)) expect(total(all.filter((r) => r.paidExpenseId === e.id).map((r) => r.amount))).toBe(e.fromGoalAmount);
}

describe("spent, written now", () => {
  const spend = (amount: number, accountId = "revolut") => run({ how: "spent", date: end, amount, accountId, categoryId: "travel" });

  it("exactly what was saved: Eurobank does not go down again, Revolut goes down by its 200", () => {
    const out = spend(700);
    expectWhole(out, 700);
    expect(out.written.filter((r) => r.type === "expense").map((e) => [e.amount, e.accountId])).toEqual([[500, "eurobank"], [200, "revolut"]]);
    expect(byCard(out.written)).toEqual({ revolut: -200 });
    expect(byCard(out.all)).toEqual({ eurobank: -500, revolut: -200 });
    // 700 spent, all of it the goal's; the balance is down by the 700 once.
    expect([spending(out.all), sumGoalPaid(out.all), out.ended.spent]).toEqual([700, 700, 700]);
    expect(total(out.all.map((r) => balanceDelta(r)))).toBe(-700);
  });

  it("less: what is left over is available again", () => {
    const out = spend(620.45);
    expectWhole(out, 700);
    // 620,45 = Athanasia's 500 + 120,45 from Revolut; of its 200, 79,55 is free.
    expect(byCard(out.all)).toEqual({ eurobank: -500, revolut: -120.45 });
    expect([spending(out.all), sumGoalPaid(out.all)]).toEqual([620.45, 620.45]);
    expect(out.written.filter((r) => r.contributionType === "withdrawal" && !r.paidExpenseId).map((r) => r.amount)).toEqual([79.55]);
    expect(total(out.all.map((r) => balanceDelta(r)))).toBe(-620.45);
  });

  it("less than what Athanasia holds: she gives the rest back into Eurobank, Revolut is untouched", () => {
    const out = spend(450);
    expectWhole(out, 700);
    expect(byCard(out.written)).toEqual({ eurobank: 50 });
    expect(byCard(out.all)).toEqual({ eurobank: -450 });
    expect(spending(out.all)).toBe(450);
  });

  it("more: what the goal did not have is an ordinary cost of the card", () => {
    const out = spend(780.3);
    expectWhole(out, 700);
    expect(byCard(out.all)).toEqual({ eurobank: -500, revolut: -280.3 });
    // 780,30 spent, 700 from the goal: 80,30 of the month's own.
    expect([spending(out.all), sumGoalPaid(out.all)]).toEqual([780.3, 700]);
    expect(out.written.find((r) => r.type === "expense" && r.accountId === "revolut")).toMatchObject({ amount: 280.3, fromGoalAmount: 200 });
  });

  it("paid with another card than the one that kept it: that card goes down, the other is only freed", () => {
    const out = spend(700, "eurobank");
    expectWhole(out, 700);
    expect(byCard(out.all)).toEqual({ eurobank: -700 });
  });
});

describe("spent, already written", () => {
  const hotel = expense("hotel", 400, "revolut");
  const flights = expense("flights", 250.75, "eurobank");

  it("several expenses: each tied for the whole of it, no new expense, no card moves for them", () => {
    // Kept in the banks only, 700 in all.
    const before = [mirror(300, "deposit", "eurobank"), mirror(400, "deposit", "revolut"), hotel, flights];
    const out = run({ how: "written", date: end, expenses: [hotel, flights] }, before);
    expectWhole(out, 700);
    expect(out.written.some((r) => r.type === "expense")).toBe(false);
    expect(out.ties.map((t) => [t.id, t.fromGoalAmount])).toEqual([["hotel", 400], ["flights", 250.75]]);
    expect(out.ended.tiedIds).toEqual(["hotel", "flights"]);
    expect(byCard(out.all)).toEqual(byCard(before));
    expect([spending(out.all), sumGoalPaid(out.all), out.ended.spent]).toEqual([650.75, 650.75, 650.75]);
  });

  it("bigger than the goal: it is tied for what the goal had", () => {
    const big = expense("big", 900, "revolut");
    const out = run({ how: "written", date: end, expenses: [big] }, [mirror(700, "deposit", "revolut"), big]);
    expectWhole(out, 700);
    expect(out.ties).toEqual([{ id: "big", fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 700 }]);
    expect(out.ended.spent).toBe(900);
  });
});

describe("back to available", () => {
  it("Athanasia gives the 500 back, the 200 is free, nothing is spent", () => {
    const out = run({ how: "back", date: end });
    expectWhole(out, 700);
    expect(byCard(out.all)).toEqual({});
    expect([spending(out.all), out.ended.spent, out.ended.how]).toEqual([0, 0, "back"]);
    expect(total(out.all.map((r) => balanceDelta(r)))).toBe(0);
  });
});

describe("what is in the goal, and where", () => {
  it("someone else's part is never the user's to spend", () => {
    // 150 of his own and Nikos' 550: only the 150 comes out.
    const out = run({ how: "spent", date: end, amount: 150, accountId: "revolut", categoryId: "travel" }, [mirror(150, "deposit", "revolut")], { ...TRIP, totalCovered: 550 } as InvestmentGoalWithStats);
    expectWhole(out, 150);
    expect(spending(out.all)).toBe(150);
  });

  it("money from before goals were in Transactions: no record frees what was never set aside there", () => {
    const out = run({ how: "spent", date: end, amount: 700, accountId: "revolut", categoryId: "travel" }, [mirror(300, "deposit", "revolut")]);
    expect(total(out.contributions.map((c) => c.data.amount))).toBe(700);
    expect(goalHeldTotal(out.all)).toBe(0);
    // 700 out of the card, 300 of it from what was set aside.
    expect([byCard(out.all), sumGoalPaid(out.all)]).toEqual([{ revolut: -700 }, 300]);
  });

  it("more taken from a card than it kept: the pots still add up to the goal", () => {
    const pots = goalPots({ ...TRIP, totalSaved: 100 } as InvestmentGoalWithStats, [mirror(300, "deposit", "eurobank"), mirror(200, "withdrawal", "revolut")]);
    expect(total(pots.map((p) => p.amount))).toBe(100);
    expect(pots.every((p) => p.amount > 0)).toBe(true);
  });

  it("odd cents over three cards: not one lost", () => {
    const before = [mirror(333.33, "deposit", "a"), mirror(333.33, "deposit", "b"), mirror(33.34, "deposit", "c")];
    const out = run({ how: "spent", date: end, amount: 699.99, accountId: "a", categoryId: "travel" }, before);
    expectWhole(out, 700);
    expect(byCard(out.all)).toEqual({ a: -699.99 });
  });
});

describe("the goal afterwards", () => {
  const goal: InvestmentGoal = { id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetAmount: 700, targetPeriod: "custom", deadline: new Date(2027, 5, 1), isActive: true, isCompleted: false, createdAt: day, updatedAt: day };
  const deposit = (id: string, amount: number): InvestmentContribution => ({ id, userId: "u", goalId: "trip", amount, contributionType: "deposit", date: day, createdAt: day, updatedAt: day });

  it("stays complete at what it had come to, though its money has left; without the mark it is a goal that paid it all and goes on", () => {
    const out = run({ how: "spent", date: end, amount: 700, accountId: "revolut", categoryId: "travel" });
    const moves = [deposit("a", 500), deposit("b", 200), ...out.contributions.map(({ id, data }) => ({ ...data, id, userId: "u", createdAt: end, updatedAt: end }) as InvestmentContribution)];
    const stats = computeGoalStats({ ...goal, ended: out.ended }, moves);
    expect([stats.status, stats.percentageReached, stats.remaining, stats.totalSaved]).toEqual(["completed", 100, 0, 0]);
    expect(stats.monthlyRequired).toBeUndefined();
    expect(goalHeadline(stats)).toEqual({ saved: 700, target: 700, pct: 100 });
    const open = computeGoalStats(goal, moves);
    expect([open.totalSaved, open.spentSoFar, open.percentageReached]).toEqual([0, 700, 100]);
    // Freed, not spent: nothing of it was put to the goal's use.
    const freed = run({ how: "back", date: end }).contributions.map(({ id, data }) => ({ ...data, id, userId: "u", createdAt: end, updatedAt: end }) as InvestmentContribution);
    expect(computeGoalStats(goal, [...moves.slice(0, 2), ...freed]).percentageReached).toBe(0);
  });

  it("closed before it was full: done, but at the share it had come to, 700 of 1.000", () => {
    const out = run({ how: "back", date: end });
    const moves = [deposit("a", 500), deposit("b", 200), ...out.contributions.map(({ id, data }) => ({ ...data, id, userId: "u", createdAt: end, updatedAt: end }) as InvestmentContribution)];
    const stats = computeGoalStats({ ...goal, targetAmount: 1000, ended: out.ended }, moves);
    expect([stats.status, stats.remaining]).toEqual(["completed", 0]);
    expect(goalHeadline(stats)).toEqual({ saved: 700, target: 1000, pct: 70 });
  });

  it("what it spent follows its expenses: one corrected or deleted since is not told from memory", () => {
    const { ended, all } = run({ how: "spent", date: end, amount: 700, accountId: "revolut", categoryId: "travel" });
    expect(goalSpent({ id: goal.id, ended }, undefined)).toBe(700);
    expect(goalSpent({ id: goal.id, ended }, all)).toBe(700);
    const fixed = all.map((tx) => (tx.type === "expense" && tx.amount === 200 ? { ...tx, amount: 180.5 } : tx));
    expect(goalSpent({ id: goal.id, ended }, fixed)).toBe(680.5);
    expect(goalSpent({ id: goal.id, ended }, all.filter((tx) => !(tx.type === "expense" && tx.amount === 200)))).toBe(500);
  });
});

it("only plain expenses can be said to have been paid by it, the newest first", () => {
  const later = expense("later", 10, "a", { date: end });
  const plain = expense("plain", 20, "a");
  const rows = [plain, later, expense("goal", 5, "a", { fromGoalId: "x" }), expense("bill", 5, "a", { billId: "b" }), expense("locked", 5, "a"), expense("income", 5, "a", { type: "income" }), ...RECORDS];
  expect(payableExpenses(rows, (tx) => tx.id === "locked").map((tx) => tx.id)).toEqual(["later", "plain"]);
});
