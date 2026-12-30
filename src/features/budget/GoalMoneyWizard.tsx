import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import type { CreateInvestmentContributionDTO, CreateTransactionDTO, InvestmentGoalWithStats } from "../../shared/types/IndexTypes";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import ContributionWizard, { type StepsBefore } from "./ContributionWizard";
import { isSavingsGoal } from "./goalKinds";
import { useAddContribution } from "./useInvestments";

/** Money into or out of one goal or investment, with its save: the same from its page and from «Νέα συναλλαγή». */
export function GoalMoneyWizard({ goal, kind, onClose, before }: { goal: InvestmentGoalWithStats; kind: "deposit" | "withdrawal"; onClose: () => void; before?: StepsBefore }) {
  const { t } = useTranslation();
  const add = useAddContribution();
  const isGoal = isSavingsGoal(goal);
  // It closes on the row put on screen, not on the server's answer; a refusal arrives as a toast.
  const save = (data: CreateInvestmentContributionDTO, expense?: CreateTransactionDTO): Promise<void> =>
    saveWithoutWaiting(
      add,
      { data, goalName: goal.name, isGoalTransaction: isGoal, ...(expense ? { expense } : {}) },
      () => toast.error(t(kind === "deposit" ? "goals.depositFailed" : "goals.withdrawFailed")),
      [["investmentGoals", data.goalId]],
    );
  return <ContributionWizard goal={goal} kind={kind} isGoal={isGoal} onClose={onClose} before={before} onSubmit={save} />;
}
