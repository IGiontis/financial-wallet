import { useTranslation } from "react-i18next";
import { newDocId } from "../../firebase/firestore";
import type { Transaction, UpdateTransactionDTO } from "../../shared/types/IndexTypes";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { useMoneyAccounts } from "../accounts/useMoneyAccounts";
import { goalExpenseEdit, paidByHolder, type GoalExpenseEdit } from "./goalExpenseEdit";
import { useAllContributions, useGoalMoney, useInvestmentGoals } from "./useInvestments";

/**
 * An expense a goal paid, being corrected. `wanted`: it is one, and its money is its own to change; the goals are read only
 * then. `open`: its goal still goes on, so the money can change; `edit` works out what a change does, `save` writes it.
 */
export function useGoalExpenseEdit(expense: Transaction, wanted: boolean) {
  const { t } = useTranslation();
  const { data: goals, missing, isError } = useInvestmentGoals({ fetch: wanted });
  const { data: contributions = [] } = useAllContributions({ fetch: wanted });
  const { latest, transactions, isLoading } = useMoneyAccounts();
  const goalMoney = useGoalMoney();
  const goal = wanted ? goals.find((g) => g.id === expense.fromGoalId && !g.ended) : undefined;

  const edit = (data: UpdateTransactionDTO): GoalExpenseEdit =>
    goalExpenseEdit(goal!, contributions, transactions, expense, data, {
      words: { spent: t("goalEnd.noteSpent"), back: t("goalEnd.noteBack"), fromGoal: "" },
      newId: () => newDocId("transactions"),
      readAt: latest?.at,
    });

  return {
    loading: wanted && !isError && (missing || isLoading),
    open: !!goal,
    goal,
    /** Someone who held the goal's money paid it: no card of the user's is behind it. */
    byHolder: !!goal && paidByHolder(expense, transactions),
    edit,
    save: ({ records }: GoalExpenseEdit, failed: () => void) => saveWithoutWaiting(goalMoney, { goalId: goal!.id, records }, failed, [["investmentGoals", goal!.id]]),
  };
}
