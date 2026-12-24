import { useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FORM_MODAL } from "../../../shared/components/formModal";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import type { InvestmentGoalWithStats, UpdateInvestmentGoalDTO } from "../../../shared/types/IndexTypes";
import { GoalWhyStep } from "./GoalWhyStep";

/** «Για τι είναι;» alone, for a goal made before it was asked: one pick and Save. */
export function GoalWhyModal({ goal, onClose, onSubmit }: { goal: InvestmentGoalWithStats; onClose: () => void; onSubmit: (goalId: string, data: UpdateInvestmentGoalDTO) => Promise<void> }) {
  const { t } = useTranslation();
  const [categoryId, setCategoryId] = useState("");
  const [tried, setTried] = useState(false);

  const save = () => {
    if (!categoryId) {
      setTried(true);
      return;
    }
    void onSubmit(goal.id, { categoryId });
    toast.success(t("goals.updatedSuccess", { name: goal.name }));
    celebrateSave({ kind: "edit", collection: "investmentGoals", id: goal.id });
    onClose();
  };

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>{t("goals.wizard.title_why")}</ModalHeader>
      <ModalBody>
        <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }}>
          <span aria-hidden>{goal.icon ?? "🎯"}</span> {goal.name}
        </div>
        <GoalWhyStep value={categoryId} onChange={setCategoryId} error={tried && !categoryId ? t("validation.goalWhyRequired") : undefined} />
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="cancel" onClick={onClose}>
            {t("common.cancel")}
          </ActionButton>
        }
      >
        <ActionButton intent="save" onClick={save}>
          {t("common.save")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
