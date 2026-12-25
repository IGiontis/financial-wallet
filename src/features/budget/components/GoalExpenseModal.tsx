import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { ownSaved } from "../goalHolding";
import { useGoalMoney } from "../useInvestments";
import { GoalOfDialog } from "./GoalOfDialog";
import { GoalSpentFields } from "./GoalSpentFields";
import { useGoalSpent } from "./useGoalSpent";

/** «+ Έξοδο»: one payment out of a goal that filled and keeps the rest (DECISIONS `[goal:spend-slowly]`). */
export function GoalExpenseModal({ goal, onClose }: { goal: InvestmentGoalWithStats; onClose: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const goalMoney = useGoalMoney();
  const spent = useGoalSpent(goal, { goesOn: true });
  const { isLoading, spend } = spent;

  const save = () => {
    if (!spent.canSave) return spent.setTried(true);
    void saveWithoutWaiting(goalMoney, { goalId: goal.id, records: spent.payRecords() }, () => toast.error(t("goalEnd.expenseFailed")), [["investmentGoals", goal.id]]);
    toast.success(t("goalEnd.doneExpense", { amount: format(spent.total), name: goal.name }));
    celebrateSave({ kind: "edit", collection: "investmentGoals", id: goal.id });
    onClose();
  };

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {t("goalEnd.expenseTitle")}
      </ModalHeader>
      <ModalBody>
        <GoalOfDialog goal={goal}>{t("goalEnd.leftInIt", { amount: format(ownSaved(goal)) })}</GoalOfDialog>
        {isLoading ? <SkeletonRows count={3} icon={false} /> : <GoalSpentFields spent={spent} onLeave={onClose} />}
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="cancel" onClick={onClose}>
            {t("common.cancel")}
          </ActionButton>
        }
      >
        <ActionButton intent="save" onClick={save} disabled={isLoading || spend.blocked}>
          {t("common.save")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
