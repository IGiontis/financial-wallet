import { firestoreToDate, startOfDay } from "../../shared/utils/dates";
import { isGoalWithdrawal, isSpending } from "../../shared/utils/moneyModel";
import { textKey } from "../../shared/utils/cleanText";
import { round2 } from "../../shared/utils/rounding";
import type { InvestmentContribution, Transaction } from "../../shared/types/IndexTypes";

// Money a goal spent is two records: the goal's withdrawal, which names the expense it paid (`paidExpenseId`), and the
// expense, which says which goal paid how much of it (`fromGoalId`, `fromGoalAmount`). Shown as one row (`oneRowPerMove`).

/** Whether a mirrored record is the one this contribution was written with, by all it copied from it. */
export const isMirrorOf = (tx: Transaction, contribution: InvestmentContribution) =>
  tx.isInvestmentTransaction === true &&
  tx.contributionType === contribution.contributionType &&
  tx.amount === contribution.amount &&
  firestoreToDate(tx.date).getTime() === firestoreToDate(contribution.date).getTime();

/**
 * The record in Transactions that goes with a contribution; nothing stores which it is. Of several alike, the one that paid
 * the same expense, then one that paid none; and before others the one kept where the contribution was.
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
 * The tie to write with a change to this expense, when it was only worked out as it was read: the pair is recognised by the
 * expense's words, so changing them would undo it.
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

const dayAndCard = (tx: Transaction) => `${startOfDay(firestoreToDate(tx.date)).getTime()}|${tx.accountId ?? ""}`;

/**
 * Pairs whose records do not name each other, tied as they are read (`tiedOnRead`), nothing written: a withdrawal and an
 * expense of the same amount, day and card, by the app's note or, with no note, the goal's name. Then, by the note alone, a
 * smaller withdrawal beside a whole expense. Each expense is used once; a withdrawal without one was money set free.
 */
export function pairOldGoalSpends(transactions: Transaction[]): Transaction[] {
  const loose = transactions.filter((tx) => isGoalWithdrawal(tx) && !tx.paidExpenseId && tx.goalName);
  if (loose.length === 0) return transactions;

  // Each withdrawal looks only at its own day and card: this runs on every read, over every record.
  const expenses = new Map<string, Transaction[]>(loose.map((out) => [dayAndCard(out), []]));
  for (const tx of transactions) if (isSpending(tx) && !tx.fromGoalId) expenses.get(dayAndCard(tx))?.push(tx);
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
      const expense = expenses.get(dayAndCard(out))?.find((e) => !changed.has(e.id) && tied(e, out));
      if (!expense) continue;
      changed.set(expense.id, { ...expense, fromGoalId: out.goalId, fromGoalName: out.goalName, fromGoalAmount: Math.abs(out.amount), tiedOnRead: true });
      changed.set(out.id, { ...out, paidExpenseId: expense.id, tiedOnRead: true });
    }
  return changed.size === 0 ? transactions : transactions.map((tx) => changed.get(tx.id) ?? tx);
}
