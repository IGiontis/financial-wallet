import { firestoreToDate, startOfDay } from "../../shared/utils/dates";
import { isGoalWithdrawal, isSpending } from "../../shared/utils/moneyModel";
import { textKey } from "../../shared/utils/cleanText";
import { round2 } from "../../shared/utils/rounding";
import type { InvestmentContribution, Transaction } from "../../shared/types/IndexTypes";

// Money a goal spent is two records: the goal's withdrawal, which names the
// expense it paid (`paidExpenseId`), and the expense, which says which goal
// paid how much of it (`fromGoalId`, `fromGoalAmount`). One thing that
// happened, shown as one row (`oneRowPerMove`).

/** Whether a mirrored record is the one this contribution was written with, by all it copied from it. */
export const isMirrorOf = (tx: Transaction, contribution: InvestmentContribution) =>
  tx.isInvestmentTransaction === true &&
  tx.contributionType === contribution.contributionType &&
  tx.amount === contribution.amount &&
  firestoreToDate(tx.date).getTime() === firestoreToDate(contribution.date).getTime();

/**
 * The record in Transactions that goes with a contribution. Nothing stores which it is. Of several alike, the one that
 * paid the same expense, then one that paid none; and before others the one kept where the contribution was.
 */
export function mirrorOf(contribution: InvestmentContribution, transactions: readonly Transaction[]): Transaction | undefined {
  const place = ({ accountId = "", heldBy = "" }: Pick<Transaction, "accountId" | "heldBy">) => `${accountId}|${heldBy}`;
  const elsewhere = (tx: Transaction) => Number(place(tx) !== place(contribution));
  const alike = transactions.filter((tx) => tx.goalId === contribution.goalId && isMirrorOf(tx, contribution)).sort((a, b) => elsewhere(a) - elsewhere(b));
  return alike.find((tx) => tx.paidExpenseId === contribution.paidExpenseId) ?? alike.find((tx) => !tx.paidExpenseId) ?? alike[0];
}

/** An expense as it is once `amount` of what a goal paid of it is taken back; at nothing, an ordinary expense. */
export function withLessFromGoal<T extends Pick<Transaction, "fromGoalId" | "fromGoalName" | "fromGoalAmount" | "goalPartId">>(expense: T, amount: number): T {
  const left = round2((expense.fromGoalAmount ?? 0) - amount);
  if (left > 0.005) return { ...expense, fromGoalAmount: left };
  const plain = { ...expense };
  delete plain.fromGoalId;
  delete plain.fromGoalName;
  delete plain.fromGoalAmount;
  delete plain.goalPartId;
  return plain;
}

/** What ties an old pair for good: the fields its two records are missing. */
export interface GoalTie extends Pick<Transaction, "fromGoalId" | "fromGoalName" | "fromGoalAmount"> {
  withdrawalId: string;
}

/**
 * The tie to write with a change to this expense, when it was only worked out as it was read: its words are what the
 * pair is recognised by, so changing them would undo it.
 */
export function tieToWrite(transactions: Transaction[], expenseId: string): GoalTie | undefined {
  const expense = transactions.find((tx) => tx.id === expenseId);
  const withdrawal = expense?.tiedOnRead ? transactions.find((tx) => tx.paidExpenseId === expenseId) : undefined;
  if (!expense || !withdrawal) return undefined;
  return { withdrawalId: withdrawal.id, fromGoalId: expense.fromGoalId, fromGoalName: expense.fromGoalName, fromGoalAmount: expense.fromGoalAmount };
}

/** «Από τον στόχο «Laptop»», in either language: the note both writers put on the expense. */
const notesFor = (goalName: string) => [`Από τον στόχο «${goalName}»`, `From the goal “${goalName}”`].map(textKey);

const sameAmount = (a: Transaction, b: Transaction) => Math.abs(Math.abs(a.amount) - Math.abs(b.amount)) < 0.005;

const sameDayAndCard = (a: Transaction, b: Transaction) =>
  (a.accountId ?? "") === (b.accountId ?? "") &&
  startOfDay(firestoreToDate(a.date)).getTime() === startOfDay(firestoreToDate(b.date)).getTime();

/**
 * Pairs written before the two records named each other, tied as they are read
 * — nothing is written, only marked (`tiedOnRead`). A pair is a goal's
 * withdrawal and an expense of the same amount, day and card that says it came
 * from that goal: by the note the app wrote on it or, with no note at all, by
 * carrying the goal's name. A goal closed when only part of its money was on
 * record wrote a smaller withdrawal beside the whole expense: tied by the note
 * alone, once the equal ones are. Each expense is used once; a withdrawal with
 * no such expense was money set free, and stays as it is.
 */
export function pairOldGoalSpends(transactions: Transaction[]): Transaction[] {
  const loose = transactions.filter((tx) => isGoalWithdrawal(tx) && !tx.paidExpenseId && tx.goalName);
  if (loose.length === 0) return transactions;

  const expenses = transactions.filter((tx) => isSpending(tx) && !tx.fromGoalId);
  const changed = new Map<string, Transaction>();
  const says = (e: Transaction, out: Transaction) => notesFor(out.goalName!).includes(textKey(e.notes ?? ""));
  const named = (e: Transaction, out: Transaction) =>
    !e.notes?.trim() && [out.goalName!, ...(out.heldBy ? [`${out.goalName} · ${out.heldBy}`] : [])].some((name) => textKey(e.description) === textKey(name));
  // The surest ties first, over every withdrawal, before the looser ones.
  const ties = [
    (e: Transaction, out: Transaction) => sameAmount(e, out) && says(e, out),
    (e: Transaction, out: Transaction) => sameAmount(e, out) && named(e, out),
    (e: Transaction, out: Transaction) => Math.abs(e.amount) > Math.abs(out.amount) && says(e, out),
  ];
  for (const tied of ties)
    for (const out of loose) {
      if (changed.has(out.id)) continue;
      const expense = expenses.find((e) => !changed.has(e.id) && sameDayAndCard(e, out) && tied(e, out));
      if (!expense) continue;
      changed.set(expense.id, { ...expense, fromGoalId: out.goalId, fromGoalName: out.goalName, fromGoalAmount: Math.abs(out.amount), tiedOnRead: true });
      changed.set(out.id, { ...out, paidExpenseId: expense.id, tiedOnRead: true });
    }
  return changed.size === 0 ? transactions : transactions.map((tx) => changed.get(tx.id) ?? tx);
}
