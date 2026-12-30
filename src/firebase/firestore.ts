// The data layer's one door: every read and write of an account's records, by subject. The rest of the app imports from here;
// a file of `data/` imports only the ones below it (`writes`, then `users` and `debtCash`, then the subjects).

export { withoutUndefinedDeep, forUpdate, newDocId, stillThere } from "./data/writes";
export { createUser, getUser, updateUser, saveWorkspaceValue } from "./data/users";
export { createTransaction, getTransactions, type BillPaymentLink, updateTransaction, type PaidByGoal, deleteTransaction, undoArrival, saveTransfer, deleteTransfer } from "./data/transactions";
export { getCategories, createCategories, updateCategories, deleteCategories } from "./data/categories";
export { createInvestmentGoal, getInvestmentGoals, updateInvestmentGoal, type CoveredErase, CoveredRepaidError, deleteInvestmentGoal, writeGoalMoney, reopenInvestmentGoal, placeGoalMoney } from "./data/goals";
export { getAllContributions, createContributionWithTransaction, createCoveredFunding, deleteContribution } from "./data/contributions";
export { getBills, createBill, updateBill, deleteBill, getBillPayments, markBillPaid, markBillCleared, updateBillPayment, markBillPeriodsSettled, unmarkBillPaid } from "./data/bills";
export { type DebtCash, syncDebtCash, saveGapRecords } from "./data/debtCash";
export { getDebts, getDebtPayments, getDebtsByIds, createDebt, updateDebt, editDebt, type DebtDeleted, deleteDebt, type ClosedDebtsDeleted, deleteClosedDebts, createDebtPayment, updateDebtPayment, deleteDebtPayment, editCoveredDebt } from "./data/debts";
export { type ResetScope, resetUserData } from "./data/reset";
export { type AccountWipe, deleteAllUserData } from "./data/accountWipe";
