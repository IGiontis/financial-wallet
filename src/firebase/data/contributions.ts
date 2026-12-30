import { doc, collection, query, where, serverTimestamp, writeBatch } from "../firestoreApi";
import { db } from "../config";
import { writtenNow } from "../writtenNow";
import { commitLogged, syncedList } from "../syncList";
import { withItsDays } from "../storedDays";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { mirrorOf, withLessFromGoal } from "../../features/budget/goalSpending";
import { refuseFutureDates } from "../../shared/utils/dates";
import { cleanDocument } from "../../shared/utils/cleanText";
import type { CreateDebtDTO, Transaction, CreateTransactionDTO, InvestmentContribution, CreateInvestmentContributionDTO } from "../../shared/types/IndexTypes";
import { newDocId, readIfThere, forUpdate, readAll } from "./writes";
import { type DebtCash, commitWithDebtCash } from "./debtCash";

// Every contribution of a user in one list, so goal stats need no read per goal. Read whole once per device, then only what
// changed (`syncedList`).
export const getAllContributions = (userId: string) => syncedList<InvestmentContribution>("investmentContributions", userId);

// Atomically writes a contribution AND its mirrored transaction in one batch.
// Either both land or neither does — no orphaned records if one write fails.
export const createContributionWithTransaction = async (
  userId: string,
  contribution: CreateInvestmentContributionDTO,
  transaction: CreateTransactionDTO,
  /** From `newDocId`, when the caller has already shown both rows under them. */
  ids: { contributionId: string; transactionId: string; expenseId?: string } = { contributionId: newDocId("investmentContributions"), transactionId: newDocId("transactions") },
  /** What a goal's withdrawal was spent on, written with it under `ids.expenseId`. */
  expense?: CreateTransactionDTO,
) => {
  // A deposit or withdrawal happened: today or earlier.
  refuseFutureDates([contribution.date, transaction.date, ...(expense ? [expense.date] : [])]);
  const batch = writeBatch(db);

  const contributionRef = doc(db, "investmentContributions", ids.contributionId);
  batch.set(contributionRef, {
    ...cleanDocument({ ...contribution, paidExpenseId: expense ? ids.expenseId : undefined, userId }),
    createdAt: writtenNow(),
    updatedAt: serverTimestamp(),
  });

  const transactionRef = doc(db, "transactions", ids.transactionId);
  batch.set(transactionRef, {
    ...cleanDocument({ ...transaction, userId }),
    createdAt: writtenNow(),
    updatedAt: serverTimestamp(),
  });

  if (expense && ids.expenseId) {
    batch.set(doc(db, "transactions", ids.expenseId), { ...cleanDocument({ ...expense, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }

  await batch.commit();
  return { contributionId: contributionRef.id, transactionId: transactionRef.id, ...(expense && ids.expenseId ? { expenseId: ids.expenseId } : {}) };
};

/**
 * Someone paid part of a goal for you: the contribution, the debt and the expense (dated the day they paid), in one batch. The
 * contribution has no mirror: no money of yours moved. `cash`: the debt's own money, in the same batch. Ids are chosen up front,
 * so saving again writes the same documents.
 */
export const createCoveredFunding = async (
  userId: string,
  ids: { contributionId: string; debtId: string; expenseId: string },
  data: { contribution: CreateInvestmentContributionDTO; debt: CreateDebtDTO; expense: CreateTransactionDTO },
  cash?: DebtCash,
) => {
  refuseFutureDates([data.contribution.date, data.debt.date, data.expense.date]);
  const stamp = () => ({ createdAt: writtenNow(), updatedAt: serverTimestamp() });
  await commitWithDebtCash((batch) => {
    batch.set(doc(db, "investmentContributions", ids.contributionId), { ...cleanDocument({ ...data.contribution, userId, debtId: ids.debtId }), ...stamp() });
    batch.set(doc(db, "debts", ids.debtId), { ...cleanDocument({ ...data.debt, userId, coveredExpenseId: ids.expenseId }), ...stamp() });
    batch.set(doc(db, "transactions", ids.expenseId), { ...cleanDocument({ ...data.expense, userId }), ...stamp() });
  }, cash);
  return ids;
};

/**
 * The change that takes `amount` off what a goal paid of an expense; at nothing left it is an ordinary one. Undefined when
 * the expense is gone. A failed read stops the delete, or the expense would go on saying a goal paid it.
 */
const lessFromGoal = async (expenseId: string | undefined, amount: number) => {
  if (!expenseId) return undefined;
  const snap = await readIfThere("transactions", expenseId);
  if (!snap) return undefined;
  const { fromGoalId = null, fromGoalName = null, fromGoalAmount = null, goalPartId = null } = withLessFromGoal(snap.data() as Transaction, amount);
  return { ref: doc(db, "transactions", expenseId), data: { ...forUpdate({ fromGoalId, fromGoalName, fromGoalAmount, goalPartId }), updatedAt: serverTimestamp() } };
};

/**
 * Deletes one contribution and the transaction that mirrors it (`mirrorOf`); a withdrawal that paid an expense takes its
 * share off that expense, which stays (`lessFromGoal`). Returns the mirror's id, or `null` when there was none (older
 * contributions never had one), and the expense it changed.
 */
export const deleteContribution = async (userId: string, contribution: InvestmentContribution): Promise<{ transactionId: string | null; expenseId?: string }> => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  // Of the goal's records only those of its amount, which its mirror has exactly (`isMirrorOf`). Equality only: no composite index.
  const candidates = await readAll("transactions (mirror)", query(collection(db, "transactions"), where("userId", "==", userId), where("goalId", "==", contribution.goalId), where("amount", "==", contribution.amount)));
  const mirror = mirrorOf(contribution, candidates.docs.map((d) => withItsDays("transactions", { ...(d.data() as Transaction), id: d.id })));

  const expense = await lessFromGoal(mirror?.paidExpenseId, contribution.amount);
  await commitLogged(userId, (batch) => {
    batch.delete(doc(db, "investmentContributions", contribution.id));
    if (mirror) batch.delete(doc(db, "transactions", mirror.id));
    if (expense) batch.update(expense.ref, expense.data);
  });
  return { transactionId: mirror?.id ?? null, ...(expense ? { expenseId: expense.ref.id } : {}) };
};
