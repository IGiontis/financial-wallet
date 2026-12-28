import { useState } from "react";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FORM_MODAL } from "../../shared/components/formModal";
import { WizardSteps } from "../transactions/components/WizardSteps";
import { categoryLabel } from "../../shared/utils/categories";
import type { CategoryGroup } from "../../shared/utils/categoryNames";
import { CategoryRecords, CategoryTargetField, useCategoryTarget } from "./CategoryTarget";
import { groupKey, movedCount, type CategoryMergePlan, type MergeSources } from "./categoryMerge";

const STEPS = ["into", "review"] as const;
type Step = (typeof STEPS)[number];

interface Props {
  /** The category that goes. Always one of the user's own. */
  drop: CategoryGroup;
  /** A target chosen up front (the «Πιθανά διπλά» list). */
  into?: CategoryGroup;
  groups: readonly CategoryGroup[];
  /** What the records are, as the app holds them — the stored lists for incomes and Planner lines. */
  sources: MergeSources;
  /** Records to show beside each choice: how many transactions each carries. */
  counts: ReadonlyMap<string, number>;
  locked?: boolean;
  lockReason?: string;
  onClose: () => void;
  onMerge: (plan: CategoryMergePlan) => Promise<unknown>;
}

/**
 * One category merged into another: which one it goes into, then a review with how many records of each kind move. Only
 * targets with every side are offered (`mergeTargets`).
 */
export function CategoryMergeModal({ drop, into, groups, sources, counts, locked, lockReason, onClose, onMerge }: Props) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("into");
  const [keepKey, setKeepKey] = useState(into ? groupKey(into) : "");
  const [touched, setTouched] = useState(false);
  // Runs once (`useRunOnce`): a second press is refused before the button is
  // drawn disabled; until the answer, nothing saves again or closes the dialog.
  const [run, saving] = useRunOnce();
  const close = () => {
    if (!saving) onClose();
  };

  const label = (g: CategoryGroup) => `${g.icon ?? ""} ${categoryLabel(g.name, t)}`.trim();
  const dropLabel = label(drop);

  const { choices, keep, plan } = useCategoryTarget(drop, groups, sources, keepKey);

  // The caller says how it went (toast); a failure leaves this open, as it was, to try again.
  const save = () => {
    if (plan) void run(() => onMerge(plan));
  };

  return (
    <Modal {...FORM_MODAL} isOpen toggle={close} keyboard={!saving} centered>
      <ModalHeader toggle={saving ? undefined : close}>{t("names.mergeTitle")}</ModalHeader>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (step === "into") {
            if (keep) setStep("review");
          } else save();
        }}
        noValidate
      >
        <ModalBody>
          <WizardSteps steps={STEPS} current={step} onGo={setStep} label={(s) => t(`names.step_${s}`)} large />

          {step === "into" &&
            (choices.length === 0 ? (
              <p className="mb-0" style={{ fontSize: "var(--fs-text)" }}>
                {t("names.mergeNoTarget", { name: dropLabel })}
              </p>
            ) : (
              <CategoryTargetField id="category-merge-into" label={t("names.mergeIntoLabel", { name: dropLabel })} error={t("names.pickOneError")} choices={choices} counts={counts} value={keepKey} invalid={touched && !keep} onChange={setKeepKey} />
            ))}

          {step === "review" && keep && plan && (
            <div style={{ fontSize: "var(--fs-text)" }} data-testid="category-merge-review">
              <p className="mb-2 fw-medium text-break">
                «{dropLabel}» → «{label(keep)}»
              </p>
              {movedCount(plan) === 0 ? (
                <p className="mb-1">{t("names.noRecordsChange")}</p>
              ) : (
                <>
                  <p className="mb-1">{t("names.categoryMoves")}</p>
                  <CategoryRecords of={plan.moves} />
                </>
              )}
              <p className="mb-0 text-body-secondary">{t("names.categoryMergeDeletes", { name: dropLabel })}</p>
              {locked && <p className="mb-0 mt-2 text-body-secondary">{lockReason}</p>}
            </div>
          )}
        </ModalBody>

        <ModalFooter className="justify-content-between">
          {step === "into" ? (
            <ActionButton type="button" intent="cancel" onClick={onClose}>
              {t("common.cancel")}
            </ActionButton>
          ) : (
            <ActionButton type="button" intent="back" onClick={() => setStep("into")} disabled={saving}>
              ‹ {t("common.back")}
            </ActionButton>
          )}
          {step === "review" ? (
            // Only with its one required answer given: the rail reaches the review without one.
            <ActionButton type="submit" intent="confirm" disabled={saving || !!locked || !plan} title={lockReason}>
              {saving ? t("common.saving") : t("names.mergeAction")}
            </ActionButton>
          ) : (
            <ActionButton type="submit" intent="next" disabled={choices.length === 0 || (touched && !keep)}>
              {t("common.next")} ›
            </ActionButton>
          )}
        </ModalFooter>
      </form>
    </Modal>
  );
}

export default CategoryMergeModal;
