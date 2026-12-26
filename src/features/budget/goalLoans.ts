import type { DebtWithStatus, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { firestoreToDate } from "../../shared/utils/dates";
import { coveredExpenses } from "./coveredLink";
import { round2 } from "../../shared/utils/rounding";

/**
 * One loan someone took on to pay part of a goal, as its delete sees it. `open`: nothing paid back — asked: still owed, or
 * gone with the goal. `repaid`: some paid back — stays, since taking it back would delete repayments that really moved a
 * card. `closed`: settled or let go of — nothing to ask.
 */
export interface GoalLoan {
  debtId: string;
  person: string;
  /** What they paid — the debt as written. */
  amount: number;
  /** Paid back so far, and what is still owed. */
  repaid: number;
  remaining: number;
  date: Date;
  /** The expense of what they paid, only if it is still there — see `coveredExpenses`. */
  expenseId?: string;
  state: "open" | "repaid" | "closed";
}

/** The debt ids a goal's deposits carry: the stored link, there the moment the deposit is (`createCoveredFunding`). */
export const linkedDebtIds = (goal: Pick<InvestmentGoalWithStats, "covered">) => [...new Set((goal.covered ?? []).flatMap((c) => c.debtIds))];

/**
 * A goal's loans, by their stored links (`goal.covered`, `debt.forGoalId`), in a fixed order: day, then id. `debts` must hold
 * every linked one that exists (`useGoalLoans`); a linked id not in it was deleted. The expense is matched by
 * `coveredExpenses`, and only named if still there: deleting a missing one fails the whole write.
 */
export function goalLoans(goal: Pick<InvestmentGoalWithStats, "id" | "name" | "covered">, debts: DebtWithStatus[], transactions: Transaction[]): GoalLoan[] {
  const linked = new Set(linkedDebtIds(goal));
  const ours = debts.filter((d) => d.direction === "owed_by_me" && (linked.has(d.id) || d.forGoalId === goal.id));
  const ourIds = new Set(ours.map((d) => d.id));
  const expenses = coveredExpenses(debts, transactions, (debt) => (ourIds.has(debt.id) ? goal.name : undefined));
  return ours
    .map((debt): GoalLoan => {
      const state = debt.isSettled || debt.forgiven ? "closed" : debt.payments.length > 0 ? "repaid" : "open";
      return {
        debtId: debt.id,
        person: debt.person,
        amount: round2(debt.amount),
        repaid: round2(debt.paid),
        remaining: round2(debt.remaining),
        date: firestoreToDate(debt.date),
        expenseId: expenses.get(debt.id),
        state,
      };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime() || (a.debtId < b.debtId ? -1 : a.debtId > b.debtId ? 1 : 0));
}

/** The user's answer for one open loan: still owed, or nothing owed — erase it with the goal. */
export type LoanAnswer = "kept" | "erase";
