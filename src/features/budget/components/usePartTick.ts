import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import type { GoalPart, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { withPartDone } from "../goalParts";
import { useUpdateGoal } from "../useInvestments";

/** The ✓ of a goal's part put on or taken off, with no money written. */
export function usePartTick(goal: InvestmentGoalWithStats) {
  const { t } = useTranslation();
  const update = useUpdateGoal();
  return (part: GoalPart, done: boolean) => {
    void saveWithoutWaiting(update, { goalId: goal.id, data: { parts: withPartDone(goal.parts ?? [], part.id, done) } }, () => toast.error(t("goals.partPay.failed")), [["investmentGoals", goal.id]]);
    toast.success(t(done ? "goals.partPay.doneWhole" : "goals.partPay.undone", { name: part.label }));
  };
}
