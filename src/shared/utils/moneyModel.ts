import type { Transaction } from "../types/IndexTypes";

// The one description of what counts as money in and money out.
//
//   • A DEPOSIT into a goal or investment is money leaving the spendable pool —
//     a transfer, not spending, so it is never an expense.
//   • Money out of an INVESTMENT is money coming back, so it counts as income.
//   • Money out of a GOAL never is: it was earned once already, before it was
//     set aside. It either pays an expense (`goalPaid`) or is free again.
//   • Deposit totals are GROSS, never net.
//   • A stretch's net is income − spending + what goals paid of that spending:
//     a laptop saved for all year does not make its month a loss.
//
// Every screen that reports a total reads the rules from here.

export const isTransfer = (tx: Transaction) => !!tx.isInvestmentTransaction || !!tx.isGoalTransaction;

/**
 * Money a debt moved through a card: the sum borrowed or lent, and the part of
 * each repayment that came off the debt. It changes what the card holds and
 * nothing else — borrowing 1.000 is not earning it, lending it is not spending
 * it. Kept apart from `isTransfer`, which every report reads as a goal or an
 * investment. A repayment's interest is not one of these: it is a cost.
 */
export const isDebtTransfer = (tx: Pick<Transaction, "debtId" | "debtPart">) => !!tx.debtId && tx.debtPart !== "interest";

/** One half of a move between two of your own accounts — see `Transaction.transferId`. */
export const isAccountTransfer = (tx: Pick<Transaction, "transferId">) => !!tx.transferId;

/**
 * Money that moved between your own accounts: a loan's (see `isDebtTransfer`)
 * or a transfer's. Each changes which account holds the money and nothing
 * else, so every report of what came in or went out leaves them out.
 */
export const isMoneyMove = (tx: Pick<Transaction, "debtId" | "debtPart" | "transferId">) => isDebtTransfer(tx) || isAccountTransfer(tx);

export const isGoalContribution = (tx: Transaction) => !!tx.isGoalTransaction;

export const isInvestmentContribution = (tx: Transaction) => !!tx.isInvestmentTransaction && !tx.isGoalTransaction;

/** Money taken out of a goal — spent on it, or free again. Never income. */
export const isGoalWithdrawal = (tx: Pick<Transaction, "isGoalTransaction" | "contributionType">) => !!tx.isGoalTransaction && tx.contributionType === "withdrawal";

/** A deposit that is another goal's money, moved: put aside once already, so no stretch counts it as put aside again. */
export const isFromOtherGoal = (tx: Pick<Transaction, "isGoalTransaction" | "contributionType" | "fromGoalId">) => !!tx.isGoalTransaction && tx.contributionType !== "withdrawal" && !!tx.fromGoalId;

/** Real spending — what actually left your pocket for good. */
export const isSpending = (tx: Transaction) => !isTransfer(tx) && !isMoneyMove(tx) && tx.type === "expense";

/** Plain income plus anything pulled back out of an investment — never out of a goal. */
export const isEarning = (tx: Transaction) => (!isTransfer(tx) && !isMoneyMove(tx) && tx.type === "income") || (isInvestmentContribution(tx) && tx.contributionType === "withdrawal");

/** How much of an expense a goal's money paid — 0 for everything else. */
export const goalPaid = (tx: Transaction) => (isSpending(tx) && tx.fromGoalAmount ? Math.min(Math.abs(tx.amount), tx.fromGoalAmount) : 0);

/** The total goals paid of these records' spending, to the cent. */
export const sumGoalPaid = (transactions: Transaction[]) => Math.round(transactions.reduce((sum, tx) => sum + goalPaid(tx), 0) * 100) / 100;
