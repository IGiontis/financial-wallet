import type { CreateTransactionDTO, InvestmentContribution, Transaction } from "../../shared/types/IndexTypes";
import { TRANSFER_CATEGORY_ID } from "../../shared/utils/categories";
import { firestoreToDate, startOfDay } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";
import { contributionMirror, goalExpenses, type GoalOf } from "./goalEnd";

// Money paid for a goal that did not happen, and given back (DECISIONS `[goal:refund]`): no spending any more. A reading of the
// banks in between saw it gone, so it becomes two neutral records, out on the old day and in on the new (`refundId`); what was
// lost stays the expense. The goal's withdrawal is neutral too, and as much goes into the goal again the day it came back.

/** The fields a change writes; `null` takes one off. */
type Changed<T> = { id: string; data: { [K in keyof T]?: T[K] | null } };

export interface GoalRefund {
  /** Written as they are; `createdAt` when it stands for part of a record already there. */
  rows: { id: string; data: CreateTransactionDTO & { createdAt?: Date } }[];
  changes: Changed<Transaction>[];
  contributionChanges: Changed<InvestmentContribution>[];
}

export interface RefundAnswer {
  /** The day the money came back. */
  date: Date;
  /** What came back of each expense, by its id. */
  returned: Record<string, number>;
}

/** What a goal still open paid for and could be given back: not a bill's, a debt's or the business's, which have their own page. */
export const refundable = (goal: Parameters<typeof goalExpenses>[0], transactions: Transaction[]): Transaction[] =>
  goal.ended ? [] : goalExpenses(goal, transactions).filter((tx) => !tx.billId && !tx.debtId && !tx.debtPaymentId && !tx.businessEntryId);

const sameMove = (a: Pick<InvestmentContribution, "amount" | "contributionType" | "date">, tx: Transaction) =>
  a.contributionType === tx.contributionType && a.amount === tx.amount && firestoreToDate(a.date).getTime() === firestoreToDate(tx.date).getTime();

/**
 * What a goal paid of one expense: each withdrawal, with its record in Transactions where there is one. `claimed`: the
 * records already some other expense's.
 */
export function goalPaymentsOf(goal: Pick<GoalOf, "id">, expenseId: string, contributions: InvestmentContribution[], transactions: Transaction[], claimed = new Set<string>()): { c: InvestmentContribution; mirror?: Transaction }[] {
  const mirrors = transactions.filter((tx) => tx.isGoalTransaction && tx.goalId === goal.id && tx.contributionType === "withdrawal" && tx.paidExpenseId === expenseId);
  const pair = (c: InvestmentContribution) => {
    const mirror = mirrors.find((tx) => !claimed.has(tx.id) && sameMove(c, tx));
    if (mirror) claimed.add(mirror.id);
    claimed.add(c.id);
    return { c, mirror };
  };
  const ofGoal = contributions.filter((c) => c.goalId === goal.id && c.contributionType === "withdrawal" && !c.refundId);
  const pairs = ofGoal.filter((c) => c.paidExpenseId === expenseId).map(pair);
  // A pair from before the two named each other: its contribution is known by its figures (`pairOldGoalSpends`), also after a
  // change of the expense's words has tied its two records in Transactions.
  for (const c of ofGoal) if (!c.paidExpenseId && !claimed.has(c.id) && mirrors.some((tx) => !claimed.has(tx.id) && sameMove(c, tx))) pairs.push(pair(c));
  return pairs;
}

/**
 * What a refund writes. `cardFor`: the card a refund goes back to, for the one that paid. `contributions`: the goal's own;
 * without them the goal is being deleted, all its records with it, and only the expenses change.
 */
export function refundRecords(
  goal: Pick<GoalOf, "id" | "name">,
  transactions: Transaction[],
  answer: RefundAnswer,
  { label, cardFor, newId, contributions }: { label: string; cardFor: (paidFrom: string | undefined) => string | undefined; newId: () => string; contributions?: InvestmentContribution[] },
): GoalRefund {
  const refund: GoalRefund = { rows: [], changes: [], contributionChanges: [] };
  const claimed = new Set<string>();

  for (const expense of transactions) {
    const paid = round2(Math.abs(expense.amount));
    const back = round2(Math.min(answer.returned[expense.id] ?? 0, paid));
    if (back <= 0.005) continue;
    const lost = round2(paid - back);
    const refundId = newId();
    const paidOn = firestoreToDate(expense.date);
    // Never back before it was paid; one written with a day still to come is given back on the day said.
    const backOn = startOfDay(answer.date) < startOfDay(paidOn) && paidOn <= new Date() ? paidOn : answer.date;
    const accountId = cardFor(expense.accountId);
    /** The record that says the money was out from the day it was paid. */
    const outId = lost > 0.005 ? newId() : expense.id;

    // ── The goal's own part ──
    let fromGoal = 0;
    if (contributions) {
      let keep = lost;
      let freed = 0;
      for (const { c, mirror } of goalPaymentsOf(goal, expense.id, contributions, transactions, claimed)) {
        const kept = round2(Math.min(c.amount, keep));
        const gone = round2(c.amount - kept);
        keep = round2(keep - kept);
        if (mirror) fromGoal = round2(fromGoal + kept);
        const whole = kept <= 0.005;
        refund.contributionChanges.push({ id: c.id, data: whole ? { refundId } : { amount: kept, paidExpenseId: expense.id } });
        if (!mirror) continue;
        if (gone > 0.005) freed = round2(freed + gone);
        if (whole) refund.changes.push({ id: mirror.id, data: { refundId, refundPart: "out", paidExpenseId: outId } });
        else {
          refund.changes.push({ id: mirror.id, data: { amount: kept, paidExpenseId: expense.id } });
          if (gone > 0.005) {
            const { date, accountId: at, heldBy, inReading } = mirror;
            refund.rows.push({ id: newId(), data: { ...contributionMirror(goal, { goalId: goal.id, amount: gone, contributionType: "withdrawal", date, accountId: at, heldBy, paidExpenseId: outId }), inReading, createdAt: writtenAt(mirror), refundId, refundPart: "out" } });
          }
        }
      }
      if (freed > 0.005) refund.rows.push({ id: newId(), data: { ...contributionMirror(goal, { goalId: goal.id, amount: freed, contributionType: "deposit", date: backOn, accountId }), refundId, refundPart: "in" } });
    }

    // ── What was spent, and what was not ──
    const ofGoal = fromGoal > 0.005 || (contributions && lost > 0.005) ? { fromGoalId: goal.id, fromGoalName: expense.fromGoalName ?? goal.name, fromGoalAmount: fromGoal } : { ...NO_GOAL };
    const description = [label, expense.description].filter(Boolean).join(" · ");
    if (lost > 0.005) {
      refund.changes.push({ id: expense.id, data: { amount: lost, ...ofGoal } });
      refund.rows.push({
        id: outId,
        data: { amount: back, type: "expense", categoryId: TRANSFER_CATEGORY_ID, date: paidOn, description: expense.description, accountId: expense.accountId, inReading: expense.inReading, createdAt: writtenAt(expense), refundId, refundPart: "out" },
      });
    } else refund.changes.push({ id: expense.id, data: { ...NO_GOAL, categoryId: TRANSFER_CATEGORY_ID, metadata: null, refundId, refundPart: "out" } });
    refund.rows.push({ id: newId(), data: { amount: back, type: "income", categoryId: TRANSFER_CATEGORY_ID, date: backOn, description, accountId, refundId, refundPart: "in" } });
  }
  return refund;
}

const NO_GOAL = { fromGoalId: null, fromGoalName: null, fromGoalAmount: null, goalPartId: null };

const writtenAt = (tx: Transaction) => (tx.createdAt ? firestoreToDate(tx.createdAt) : undefined);

function changedRows<T extends { id: string }>(rows: T[], changes: Changed<T>[]): T[] {
  if (changes.length === 0) return rows;
  const byId = new Map(changes.map((c) => [c.id, c.data]));
  return rows.map((row) => {
    const data = byId.get(row.id);
    if (!data) return row;
    const next = { ...row, ...data };
    for (const [key, value] of Object.entries(data)) if (value === null) delete next[key as keyof typeof next];
    return next as T;
  });
}

/** Transactions once the refund is written; the same however many times it is put on them. */
export function withRefund(transactions: Transaction[], refund: GoalRefund | undefined, userId = ""): Transaction[] {
  if (!refund) return transactions;
  const now = new Date();
  // Tied for good now: the two records say so themselves.
  const changed = changedRows(transactions, refund.changes).map((tx) => {
    if (!tx.tiedOnRead || !refund.changes.some((c) => c.id === tx.id)) return tx;
    const tied = { ...tx };
    delete tied.tiedOnRead;
    return tied;
  });
  const rows = refund.rows.map(({ id, data }) => Object.fromEntries(Object.entries({ id, userId, updatedAt: now, ...data, createdAt: data.createdAt ?? now }).filter(([, v]) => v !== undefined)) as unknown as Transaction);
  const added = new Set(rows.map((row) => row.id));
  return [...rows, ...changed.filter((tx) => !added.has(tx.id))];
}

/** The goals' contributions once the refund is written. */
export const contributionsWithRefund = (contributions: InvestmentContribution[], refund: GoalRefund | undefined): InvestmentContribution[] => (refund ? changedRows(contributions, refund.contributionChanges) : contributions);

/** The contributions as the goals count them: a withdrawal given back whole never happened. */
export const countedContributions = (contributions: InvestmentContribution[]): InvestmentContribution[] => (contributions.some((c) => c.refundId) ? contributions.filter((c) => !c.refundId) : contributions);
