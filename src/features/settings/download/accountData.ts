import { getBusinessEntries } from "../../../firebase/business";
import { getAllContributions, getBillPayments, getBills, getCategories, getDebtPayments, getDebts, getInvestmentGoals, getTransactions, getUser } from "../../../firebase/firestore";

/**
 * Everything the account holds: the profile with its workspace (cards, readings, incomes, plan, businesses) and every list. Each
 * list asks only for what changed since it was last read (`syncedList`), so it costs about one read each; with no connection it is
 * the device's copy. One list that cannot be read fails the whole: a file with a hole would look complete.
 * The old `budgets` documents are left out: the limits live in the workspace.
 */
export async function accountData(userId: string) {
  const [profile, transactions, categories, bills, billPayments, investmentGoals, investmentContributions, debts, debtPayments, businessEntries] = await Promise.all([
    getUser(userId),
    getTransactions(userId),
    getCategories(userId),
    getBills(userId),
    getBillPayments(userId),
    getInvestmentGoals(userId),
    getAllContributions(userId),
    getDebts(userId),
    getDebtPayments(userId),
    getBusinessEntries(userId),
  ]);
  return { profile, transactions, categories, bills, billPayments, investmentGoals, investmentContributions, debts, debtPayments, businessEntries };
}

export type AccountData = Awaited<ReturnType<typeof accountData>>;
