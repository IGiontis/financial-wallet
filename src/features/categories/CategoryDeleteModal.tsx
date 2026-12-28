import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { FORM_MODAL } from "../../shared/components/formModal";
import { Skeleton } from "../../shared/components/Skeletons";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { categoryLabel } from "../../shared/utils/categories";
import type { CategoryGroup } from "../../shared/utils/categoryNames";
import { CategoryRecords, CategoryTargetField, recordsOf, useCategoryTarget } from "../names/CategoryTarget";
import type { CategoryMergePlan, MergeSources } from "../names/categoryMerge";
import { categoryUsage, totalUsage, type CategoryUsageSources } from "./categoryUsage";

interface Props {
  /** The category that goes: one of the user's own, or with `hiding` a ready one. */
  drop: CategoryGroup;
  /** Hidden from this user's lists instead of deleted. */
  hiding?: boolean;
  groups: readonly CategoryGroup[];
  /** What the app holds, or null while a list is still on its way: nothing says yet that it is free. */
  sources: CategoryUsageSources | null;
  /** The same with the incomes and Planner lines as stored, for the move to rewrite. */
  stored: MergeSources;
  /** Transactions per category document. */
  counts: ReadonlyMap<string, number>;
  locked?: boolean;
  lockReason?: string;
  onClose: () => void;
  onDelete: () => Promise<unknown>;
  /** Moves its records, then deletes (or hides) it. */
  onMove: (plan: CategoryMergePlan) => Promise<unknown>;
}

/** Deletes a category, or hides a ready one. With records in it, asks where they go and says what that does, on one screen (DECISIONS `[category:delete]`). */
export function CategoryDeleteModal({ drop, hiding = false, groups, sources, stored, counts, locked, lockReason, onClose, onDelete, onMove }: Props) {
  const { t } = useTranslation();
  const [keepKey, setKeepKey] = useState("");
  const [touched, setTouched] = useState(false);
  const [run, running] = useRunOnce();
  const { choices, keep, plan } = useCategoryTarget(drop, groups, stored, keepKey, hiding);

  // Both halves of a «both» at once: they are deleted together, so it is in use if either is.
  const usage = useMemo(() => sources && categoryUsage(drop.members.map((m) => m.id), sources), [drop, sources]);
  const inUse = usage !== null && totalUsage(usage) > 0;
  const stuck = inUse && choices.length === 0;
  const name = categoryLabel(drop.name, t);

  const close = () => {
    if (!running) onClose();
  };
  const go = () => {
    if (usage === null || stuck) return;
    if (!inUse) return void run(onDelete);
    setTouched(true);
    if (plan) void run(() => onMove(plan));
  };

  return (
    <Modal {...(inUse || running ? FORM_MODAL : {})} isOpen toggle={close} keyboard={!running} centered>
      <ModalHeader toggle={running ? undefined : close}>{t(hiding ? "categories.hideTitle" : "categories.deleteTitle")}</ModalHeader>
      <ModalBody>
        {usage === null ? (
          <Skeleton height={14} count={2} />
        ) : inUse ? (
          <div style={{ fontSize: "var(--fs-text)" }} data-testid="category-in-use">
            <p className="mb-1">{t("categories.deleteUsedBy", { name })}</p>
            <CategoryRecords of={usage} />
            {stuck ? (
              <p className="mb-0">{t("categories.moveNowhere")}</p>
            ) : (
              <CategoryTargetField id="category-move-to" label={t("categories.moveTo")} error={t("categories.moveToError")} choices={choices} counts={counts} value={keepKey} invalid={touched && !keep} onChange={setKeepKey} />
            )}
            {keep && plan && (
              <p className="mb-0 mt-3" aria-live="polite" data-testid="category-move-after">
                {plan.moves.transactions > 0 && `${t("categories.moveAfter", { name: categoryLabel(keep.name, t), count: recordsOf(keep, counts) + plan.moves.transactions, before: recordsOf(keep, counts) })} `}
                {t(hiding ? "categories.moveHideNote" : "categories.moveNote", { name })}
              </p>
            )}
          </div>
        ) : (
          <p className="mb-0" style={{ fontSize: "var(--fs-lead)" }}>
            {t(hiding ? "categories.hideConfirm" : "categories.deleteConfirm", { name })}
            {drop.scope === "both" && !hiding && (
              <span className="d-block text-body-secondary mt-1" style={{ fontSize: "var(--fs-small)" }}>
                {t("categories.deleteBothNote")}
              </span>
            )}
          </p>
        )}
      </ModalBody>
      {/* Nowhere to move them: nothing to answer, the × closes it. */}
      {!stuck && (
        <ModalFooter>
          <ActionButton intent="cancel" onClick={close} disabled={running}>
            {t("common.cancel")}
          </ActionButton>
          {usage !== null && (
            <ActionButton intent={hiding ? "save" : "destroy"} onClick={go} disabled={running || locked || (touched && inUse && !keep)} title={lockReason} aria-busy={running || undefined}>
              {running ? t(hiding ? "common.saving" : "common.deleting") : hiding ? t(inUse ? "categories.moveAndHide" : "categories.hide") : t(inUse ? "categories.moveAndDelete" : "common.delete")}
            </ActionButton>
          )}
        </ModalFooter>
      )}
    </Modal>
  );
}
