import { coveredExpenses } from "../budget/coveredLink";
import { goalPaid } from "../../shared/utils/moneyModel";
import { goalExpenseEditable } from "../budget/goalExpenseEdit";
import type { Debt, InvestmentGoal, Transaction } from "../../shared/types/IndexTypes";

// One half of a linked set is not changed or deleted on its own from the Transactions page: the other half would say something else
// — a debt of 550 over an expense of 400, a transfer whose two halves move different sums.

/**
 * Why a record can't be changed freely here. `covered` (a friend paid it toward a goal): only payee and notes are its own, the payee
 * not when the debt finds it by its figures. `goalPaid`: payee, category and notes are, and while its goal is open (`goalOpen`;
 * undefined while the goals aren't in) its money too, if no bill holds it (`ownMoney`); deleted, its money is back in a goal still open, else free. An expense its goal paid none of is an ordinary one.
 */
export type RecordLock =
  | { kind: "goal" }
  | { kind: "transfer"; transferId: string }
  | { kind: "debt"; debtId: string; person?: string }
  | { kind: "covered"; debtId: string; person: string; payeeLocked: boolean }
  | { kind: "goalPaid"; goal: string; goalOpen?: boolean; ownMoney: boolean; payeeLocked: false }
  | { kind: "business"; entryId: string };

export interface CoveredExpense {
  debtId: string;
  person: string;
  /** The debt names this expense (`coveredExpenseId`); otherwise it is found by its figures. */
  named: boolean;
}

type DebtLike = Pick<Debt, "id" | "person" | "forGoalId" | "coveredExpenseId" | "amount" | "date" | "label">;

/** Every covered expense on the device, by its id → the debt it belongs to. */
export function coveredExpenseIndex(debts: DebtLike[], transactions: Transaction[], goals: Pick<InvestmentGoal, "id" | "name">[]): Map<string, CoveredExpense> {
  const out = new Map<string, CoveredExpense>();
  const covered = debts.filter((d) => d.forGoalId);
  if (covered.length === 0) return out;
  const byDebt = coveredExpenses(covered, transactions, (d) => goals.find((g) => g.id === d.forGoalId)?.name);
  for (const debt of covered) {
    const expenseId = byDebt.get(debt.id);
    if (expenseId) out.set(expenseId, { debtId: debt.id, person: debt.person, named: debt.coveredExpenseId === expenseId });
  }
  return out;
}

/** Only a plain expense can be a covered one — so for every other record the lock is known without the debts. */
export const mayBeCovered = (tx: Transaction) => tx.type === "expense" && !tx.transferId && !tx.refundId && !tx.debtId && !tx.goalId && !tx.isGoalTransaction && !tx.isInvestmentTransaction && !tx.businessEntryId && !tx.fromGoalId;

export function recordLock(tx: Transaction, covered: Map<string, CoveredExpense>, debts: Pick<Debt, "id" | "person">[] = [], goals?: Pick<InvestmentGoal, "id" | "ended">[]): RecordLock | undefined {
  if (tx.isGoalTransaction || tx.isInvestmentTransaction) return { kind: "goal" };
  if (tx.transferId) return { kind: "transfer", transferId: tx.transferId };
  // A debt's money kept when the debt was deleted from «Αρχείο» is an ordinary record now.
  if (tx.debtId && !tx.debtKept) return { kind: "debt", debtId: tx.debtId, person: debts.find((d) => d.id === tx.debtId)?.person };
  if (tx.businessEntryId) return { kind: "business", entryId: tx.businessEntryId };
  if (goalPaid(tx) > 0) return { kind: "goalPaid", goal: tx.fromGoalName ?? "", goalOpen: goals && goals.some((g) => g.id === tx.fromGoalId && !g.ended), ownMoney: goalExpenseEditable(tx), payeeLocked: false };
  const c = covered.get(tx.id);
  if (c) return { kind: "covered", debtId: c.debtId, person: c.person, payeeLocked: !c.named };
  return undefined;
}

/** Nothing about it can be changed here: edit and delete both live elsewhere. */
export const isFullyLocked = (lock: RecordLock | undefined) => lock?.kind === "goal" || lock?.kind === "debt" || lock?.kind === "business";
