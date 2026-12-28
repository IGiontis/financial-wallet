import { useState } from "react";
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
import { WizardSteps } from "../../transactions/components/WizardSteps";
import { ownSaved } from "../goalHolding";
import type { PartPaid } from "../goalParts";
import { useGoalMoney } from "../useInvestments";
import { GoalExpenseCheck } from "./GoalExpenseCheck";
import { GoalOfDialog } from "./GoalOfDialog";
import { GoalSpentFields } from "./GoalSpentFields";
import { useGoalSpent } from "./useGoalSpent";
import { usePartTick } from "./usePartTick";
import styles from "./css/GoalEnd.module.css";

const STEPS = ["how", "check"] as const;

/**
 * «+ Έξοδο»: one payment out of a goal that keeps the rest (DECISIONS `[goal:spend-slowly]`), filled in and then checked.
 * `row`: the part of the goal it is for; `covered`: the expenses someone else paid for the goal; `onPaid`: to what was paid of
 * the part before.
 */
export function GoalExpenseModal({ goal, row, covered, onPaid, onClose }: { goal: InvestmentGoalWithStats; row?: PartPaid; covered?: string[]; onPaid?: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const goalMoney = useGoalMoney();
  const tick = usePartTick(goal);
  const part = row?.part;
  const spent = useGoalSpent(goal, { goesOn: true, part, covered });
  const { isLoading, spend } = spent;
  const [step, setStep] = useState<(typeof STEPS)[number]>("how");

  /** An answer that stopped being enough while its check was open is asked again. */
  const ready = () => {
    if (spent.canSave) return true;
    setStep("how");
    spent.setTried(true);
    return false;
  };
  const save = () => {
    if (!ready()) return;
    void saveWithoutWaiting(goalMoney, { goalId: goal.id, records: spent.payRecords() }, () => toast.error(t("goalEnd.expenseFailed")), [["investmentGoals", goal.id]]);
    toast.success(part && spent.whole ? t("goals.partPay.doneWhole", { name: part.label }) : t("goalEnd.doneExpense", { amount: format(spent.total), name: part?.label ?? goal.name }));
    celebrateSave({ kind: "edit", collection: "investmentGoals", id: goal.id });
    onClose();
  };

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {t("goalEnd.expenseTitle")}
      </ModalHeader>
      <ModalBody>
        <WizardSteps steps={STEPS} current={step} onGo={(to) => (to === "how" || ready()) && setStep(to)} label={(s) => t(`goalEnd.step_${s}`)} large />
        {step === "how" ? (
          <>
            <GoalOfDialog goal={part ? { icon: goal.icon, name: part.label } : goal}>
              {part ? t("goals.partPay.ofGoal", { name: goal.name, amount: format(ownSaved(goal)) }) : t("goalEnd.leftInIt", { amount: format(ownSaved(goal)) })}
            </GoalOfDialog>
            {part && row.paid > 0.005 && (
              <div className={`${styles.note} mb-3`}>
                {t("goals.partPay.already", { amount: format(row.paid) })}
                <div className="d-flex flex-wrap gap-2 mt-2">
                  <ActionButton
                    intent="secondary"
                    size="sm"
                    onClick={() => {
                      tick(part, true);
                      onClose();
                    }}
                  >
                    {t("goals.partPay.thatWasAll")}
                  </ActionButton>
                  <ActionButton intent="secondary" size="sm" onClick={onPaid}>
                    {t("goals.partPay.seePaid")}
                  </ActionButton>
                </div>
              </div>
            )}
            {isLoading ? <SkeletonRows count={3} icon={false} /> : <GoalSpentFields spent={spent} onLeave={onClose} />}
          </>
        ) : (
          <GoalExpenseCheck goal={goal} spent={spent} onGo={() => setStep("how")} />
        )}
      </ModalBody>
      <DialogFooter
        back={
          step === "how" ? (
            <ActionButton intent="cancel" onClick={onClose}>
              {t("common.cancel")}
            </ActionButton>
          ) : (
            <ActionButton intent="back" onClick={() => setStep("how")}>
              ‹ {t("common.back")}
            </ActionButton>
          )
        }
      >
        {step === "how" ? (
          <ActionButton intent="next" onClick={() => ready() && setStep("check")} disabled={isLoading || spend.blocked}>
            {t("common.next")} ›
          </ActionButton>
        ) : (
          <ActionButton intent="save" onClick={save} disabled={isLoading || spend.blocked}>
            {t("common.save")}
          </ActionButton>
        )}
      </DialogFooter>
    </Modal>
  );
}
