import type { Transaction } from "../types/IndexTypes";
import { round2 } from "./rounding";

// The one description of what counts as money in and money out.
//   • A DEPOSIT into a goal or investment is a transfer, never an expense.
//   • Money out of an INVESTMENT is income. Money out of a GOAL never is: it was earned before it was set aside, and either
//     pays an expense (`goalPaid`) or is free again.
//   • Deposit totals are GROSS, never net.
//   • A stretch's net is income − spending + what goals paid of that spending.

export const isTransfer = (tx: Transaction) => !!tx.isInvestmentTransaction || !!tx.isGoalTransaction;

/**
 * Money a debt moved through a card: the sum borrowed or lent, and the part of each repayment that came off the debt. Not
 * income or spending. Apart from `isTransfer`, which every report reads as a goal or an investment. A repayment's interest
 * is not one of these: it is a cost.
 */
export const isDebtTransfer = (tx: Pick<Transaction, "debtId" | "debtPart">) => !!tx.debtId && tx.debtPart !== "interest";

/** One half of a move between two of your own accounts — see `Transaction.transferId`. */
export const isAccountTransfer = (tx: Pick<Transaction, "transferId">) => !!tx.transferId;

/** Money that was paid and given back — see `Transaction.refundId`. The goal's own records of it too. */
export const isRefunded = (tx: Pick<Transaction, "refundId">) => !!tx.refundId;

/**
 * Money that moved and nothing more: a loan's (`isDebtTransfer`), a transfer's, or money given back. Every report of what
 * came in or went out leaves them out.
 */
export const isMoneyMove = (tx: Pick<Transaction, "debtId" | "debtPart" | "transferId" | "refundId">) => isDebtTransfer(tx) || isAccountTransfer(tx) || isRefunded(tx);

export const isGoalContribution = (tx: Transaction) => !!tx.isGoalTransaction && !isRefunded(tx);

export const isInvestmentContribution = (tx: Transaction) => !!tx.isInvestmentTransaction && !tx.isGoalTransaction;

/** Money taken out of a goal — spent on it, or free again. Never income. */
export const isGoalWithdrawal = (tx: Pick<Transaction, "isGoalTransaction" | "contributionType" | "refundId">) => !!tx.isGoalTransaction && tx.contributionType === "withdrawal" && !isRefunded(tx);

/** A deposit that is another goal's money, moved: put aside once already, so no stretch counts it as put aside again. */
export const isFromOtherGoal = (tx: Pick<Transaction, "isGoalTransaction" | "contributionType" | "fromGoalId">) => !!tx.isGoalTransaction && tx.contributionType !== "withdrawal" && !!tx.fromGoalId;

/** Real spending — what actually left your pocket for good. */
export const isSpending = (tx: Transaction) => !isTransfer(tx) && !isMoneyMove(tx) && tx.type === "expense";

/** Plain income plus anything pulled back out of an investment — never out of a goal. */
export const isEarning = (tx: Transaction) => (!isTransfer(tx) && !isMoneyMove(tx) && tx.type === "income") || (isInvestmentContribution(tx) && tx.contributionType === "withdrawal");

/** How much of an expense a goal's money paid — 0 for everything else. */
export const goalPaid = (tx: Transaction) => (isSpending(tx) && tx.fromGoalAmount ? Math.min(Math.abs(tx.amount), tx.fromGoalAmount) : 0);

/** The total goals paid of these records' spending, to the cent. */
export const sumGoalPaid = (transactions: Transaction[]) => round2(transactions.reduce((sum, tx) => sum + goalPaid(tx), 0));

/** Money in that is neither a goal's or an investment's withdrawal nor money only moving between your own places. */
export const isPlainIncome = (tx: Transaction) => tx.type === "income" && !tx.isGoalTransaction && !tx.isInvestmentTransaction && !isMoneyMove(tx);
