import { describe, it, expect } from "vitest";
import { coveredShare, goalLoans, linkedDebtIds } from "./goalLoans";
import type { DebtWithStatus, Transaction } from "../../shared/types/IndexTypes";

// A goal's loans, as its delete asks about them. The ski trip: Keki paid the
// hotel, 180 €; his debt names the expense written beside it.

const DAY = new Date(2026, 9, 20, 10);
const debt = (over: Partial<DebtWithStatus> = {}) =>
  ({ id: "d1", userId: "u", person: "Keki", direction: "owed_by_me", label: "Ski", amount: 180, date: DAY, payments: [], paid: 0, remaining: 180, isSettled: false, forGoalId: "ski", createdAt: DAY, updatedAt: DAY, ...over }) as DebtWithStatus;
const tx = (id: string, over: Partial<Transaction> = {}) => ({ id, userId: "u", type: "expense", amount: 180, categoryId: "c", description: "Ski", date: DAY, createdAt: DAY, updatedAt: DAY, ...over }) as Transaction;
const GOAL = { id: "ski", name: "Ski", covered: [{ person: "Keki", amount: 180, debtIds: ["d1"] }] };

describe("a goal's loans, found by their links", () => {
  it("names the debt and the expense the debt points to", () => {
    expect(goalLoans(GOAL, [debt({ coveredExpenseId: "e1" })], [tx("e1"), tx("e2")])).toEqual([
      { debtId: "d1", person: "Keki", amount: 180, repaid: 0, remaining: 180, date: DAY, expenseId: "e1", state: "open" },
    ]);
  });

  // A goal deleted the moment after Keki's payment was recorded: its deposit (with `debtId: d1`) is on screen at once, the
  // debts list does not hold d1 yet. From that list alone nothing would be asked and the debt would stay — why
  // `useGoalLoans` reads the missing ids from the server.
  it("reproduces the report: the debts list without the new debt asks nothing", () => {
    expect(linkedDebtIds(GOAL)).toEqual(["d1"]);
    expect(goalLoans(GOAL, [], [tx("e1")])).toEqual([]);
    // A second way: with the debt read by its id, the same goal asks about it.
    expect(goalLoans(GOAL, [debt({ coveredExpenseId: "e1" })], [tx("e1")]).map((l) => l.state)).toEqual(["open"]);
  });

  it("finds a debt that names the goal though no deposit names it (the deposit deleted alone)", () => {
    expect(goalLoans({ ...GOAL, covered: [] }, [debt({ id: "d9" })], []).map((l) => l.debtId)).toEqual(["d9"]);
    // …but never a debt of another goal, or money lent rather than borrowed.
    expect(goalLoans({ ...GOAL, covered: [] }, [debt({ id: "d9", forGoalId: "other" }), debt({ id: "d8", direction: "owed_to_me" })], [])).toEqual([]);
  });

  it("finds an older debt's expense by its amount, day and the goal's name — the fallback for debts before the link", () => {
    const loans = goalLoans(GOAL, [debt()], [tx("other", { amount: 50 }), tx("e9"), tx("loan", { type: "income", debtId: "d1" })]);
    expect(loans[0].expenseId).toBe("e9");
  });

  it("finds it though the goal's name was typed with a trailing space — his «Σκι διακοπές »", () => {
    const ski = { ...GOAL, name: "Σκι διακοπές " };
    expect(goalLoans(ski, [debt({ label: "Σκι διακοπές" })], [tx("e7", { description: "Σκι διακοπές " })])[0].expenseId).toBe("e7");
    // A second way: no label, the expense's own name only.
    expect(goalLoans(ski, [debt({ label: undefined })], [tx("e7", { description: "  σκι  ΔΙΑΚΟΠΕΣ" })])[0].expenseId).toBe("e7");
  });

  it("names no expense that is no longer there — deleting a missing one fails the write", () => {
    expect(goalLoans(GOAL, [debt({ coveredExpenseId: "gone" })], [tx("e2", { amount: 99 })])[0].expenseId).toBeUndefined();
  });

  it("says which can be asked: open, partly repaid (stays), settled or let go of (history)", () => {
    const repaid = debt({ payments: [{ id: "p" }] as DebtWithStatus["payments"], paid: 50, remaining: 130 });
    expect(goalLoans(GOAL, [repaid], [])[0]).toMatchObject({ state: "repaid", repaid: 50, remaining: 130 });
    // 180 = 50 repaid + 130 left.
    expect(50 + 130).toBe(180);
    expect(goalLoans(GOAL, [debt({ isSettled: true, remaining: 0 })], [])[0].state).toBe("closed");
    expect(goalLoans(GOAL, [debt({ forgiven: { date: DAY, amount: 180, refund: true }, isSettled: true, remaining: 0 })], [])[0].state).toBe("closed");
  });

  it("the same person twice: two loans, each with its own expense, oldest first", () => {
    const two = { ...GOAL, covered: [{ person: "Keki", amount: 360, debtIds: ["d2", "d1"] }] };
    const loans = goalLoans(two, [debt({ id: "d2", date: new Date(2026, 9, 22) }), debt()], [tx("e1"), tx("e2", { date: new Date(2026, 9, 22) })]);
    expect(loans.map((l) => l.debtId)).toEqual(["d1", "d2"]);
    // A second way: two debts, two different expenses — never one claimed twice.
    expect(loans.map((l) => l.expenseId)).toEqual(["e1", "e2"]);
    expect(loans.reduce((s, l) => s + l.amount, 0)).toBe(two.covered[0].amount);
  });
});

describe("what others paid, once some of it was given back", () => {
  const goal = { covered: [{ person: "Keki", amount: 180, debtIds: ["d1"] }, { person: "Nikos", amount: 550, debtIds: ["d2", "d3"] }] };
  const all = (share: ReturnType<typeof coveredShare>) => share.repaid + share.others.reduce((sum, o) => sum + o.amount, 0);

  it.each([
    ["nothing paid back", [debt(), debt({ id: "d2", amount: 550 })], 0, [["Keki", 180], ["Nikos", 550]]],
    ["his paid back, the other not", [debt({ paid: 180, remaining: 0, isSettled: true }), debt({ id: "d2", amount: 550 })], 180, [["Nikos", 550]]],
    ["some of one of two", [debt(), debt({ id: "d2", amount: 300, paid: 300, remaining: 0 }), debt({ id: "d3", amount: 250, paid: 50.55, remaining: 199.45 })], 350.55, [["Keki", 180], ["Nikos", 199.45]]],
    ["let go of after 80: only the 80 were the user's", [debt({ paid: 80, forgiven: { date: DAY, amount: 100 }, isSettled: true, remaining: 0 }), debt({ id: "d2", amount: 550 })], 80, [["Keki", 100], ["Nikos", 550]]],
    ["interest on top is not the goal's", [debt({ paid: 200, remaining: 0 }), debt({ id: "d2", amount: 550 })], 180, [["Nikos", 550]]],
    // 185 handed over, 10 of them interest: 5 of the 180 are still owed.
    ["with interest, as long as some is owed it is his", [debt({ paid: 185, remaining: 5 }), debt({ id: "d2", amount: 550 })], 175, [["Keki", 5], ["Nikos", 550]]],
    ["all interest so far: nothing of the loan is back", [debt({ paid: 10, remaining: 183 }), debt({ id: "d2", amount: 550 })], 0, [["Keki", 180], ["Nikos", 550]]],
    ["the debt deleted: nothing says it was paid", [], 0, [["Keki", 180], ["Nikos", 550]]],
  ] as const)("%s", (_name, debts, repaid, others) => {
    const share = coveredShare(goal, debts as unknown as DebtWithStatus[]);
    expect([share.repaid, share.others.map((o) => [o.person, o.amount])]).toEqual([repaid, others]);
    // Whatever is whose, it is what the goal counts as covered: 180 + 550.
    expect(all(share)).toBeCloseTo(730, 2);
  });

  it("no one paid: nothing to say", () => expect(coveredShare({}, [debt()])).toEqual({ repaid: 0, others: [] }));
});
