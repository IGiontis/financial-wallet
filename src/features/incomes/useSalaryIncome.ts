import { useMemo } from "react";
import { useTransactions } from "../transactions/hooks/useTransactions";
import { incomeInMonth, monthlyEquivalent, salaryIncome, type Income } from "./incomesUtils";
import { useIncomeList } from "./useIncomes";

/**
 * The salary: the income marked «ο μισθός μου», the same one the Planner cuts its pay cycles at. `monthly` is what it
 * brings in an average month (`monthlyEquivalent`); `thisMonth` when it comes in the month of `now` and how much, for a
 * month drawn day by day.
 */
export function useSalaryIncome(now: Date): { income?: Income; monthly: number; thisMonth?: { amount: number; dayOfMonth: number }; isLoading: boolean } {
  const { incomes, isLoading } = useIncomeList();
  const { data: transactions = [] } = useTransactions();
  const income = useMemo(() => salaryIncome(incomes), [incomes]);
  const monthly = useMemo(() => (income ? monthlyEquivalent(income, transactions) : 0), [income, transactions]);
  const thisMonth = useMemo(() => (income ? incomeInMonth(income, transactions, now) : undefined), [income, transactions, now]);
  return { income, monthly, thisMonth, isLoading };
}
