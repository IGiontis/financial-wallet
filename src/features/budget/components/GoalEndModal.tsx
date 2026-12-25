import { lazy, Suspense, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles } from "../../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, UpdateInvestmentGoalDTO } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { PUT_ASIDE, PUT_ASIDE_ICON } from "../goalCategory";
import { goalExpenses, type GoalEndRecords } from "../goalEnd";
import { useGoalMoney, useUpdateGoal } from "../useInvestments";
import { GoalAccount } from "./GoalAccount";
import { GoalOfDialog } from "./GoalOfDialog";
import { GoalSpentFields } from "./GoalSpentFields";
import { useGoalSpent } from "./useGoalSpent";
import styles from "./css/GoalEnd.module.css";

const EditGoalModal = lazy(() => import("../EditGoalModal"));

type View = "ask" | "spent" | "keep" | "back" | "raise" | "account";

/**
 * A goal that filled — or that its owner calls done — asks what becomes of the
 * money (DECISIONS `[goal:done]`): spent (a new expense, or ones already
 * written), staying put, or available again. Only the user's own money: what
 * someone else paid was spent the day they paid.
 *
 * Full and spent from already, it opens on the account of that instead — unless
 * it has only just filled (`justFilled`).
 *
 * Closing it, or «not yet», writes nothing: the card keeps a button for it.
 */
export function GoalEndModal({ goal, justFilled = false, onClose }: { goal: InvestmentGoalWithStats; justFilled?: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const goalMoney = useGoalMoney();
  const updateGoal = useUpdateGoal();
  const spent = useGoalSpent(goal);
  const { own, holding, isLoading, transactions, cardName, spend } = spent;
  const [opened, setView] = useState<View>();
  const begun = (goal.spentSoFar ?? 0) > 0 || goalExpenses(goal, transactions).length > 0;
  const view = opened ?? (begun && !justFilled && (goal.isCompleted || own <= 0.005) ? "account" : "ask");

  const done = (said: string) => {
    toast.success(said);
    celebrateSave({ kind: "edit", collection: "investmentGoals", id: goal.id });
    onClose();
  };
  const save = (records: GoalEndRecords, said: string) => {
    void saveWithoutWaiting(goalMoney, { goalId: goal.id, records }, () => toast.error(t("goalEnd.failed")), [["investmentGoals", goal.id]]);
    done(said);
  };

  const submit = () => {
    if (view === "account") return save(spent.endWith({ how: "done", date: spent.today() }), t("goalEnd.doneAccount", { name: goal.name }));
    if (view === "back") return save(spent.endWith({ how: "back", date: spent.today() }), t("goalEnd.doneBack", { amount: format(own) }));
    if (!spent.canSave) return spent.setTried(true);
    const records = spent.closeRecords();
    save(records, spent.written ? t("goalEnd.doneWritten", { name: goal.name }) : t("goalEnd.doneSpent", { amount: format(records.ended.spent), name: goal.name }));
  };

  const keepAside = () => {
    void saveWithoutWaiting(updateGoal, { goalId: goal.id, data: { categoryId: PUT_ASIDE } }, () => toast.error(t("goals.updateFailed")), [["investmentGoals", goal.id]]);
    done(t("goalEnd.doneCushion", { name: goal.name }));
  };

  const back = () => {
    spent.setTried(false);
    setView("ask");
  };

  if (view === "raise") {
    return (
      <Suspense fallback={null}>
        <EditGoalModal
          goal={goal}
          isOpen
          startAt="target"
          onClose={onClose}
          onSubmit={(goalId: string, data: UpdateInvestmentGoalDTO) => saveWithoutWaiting(updateGoal, { goalId, data }, () => toast.error(t("goals.updateFailed")), [["investmentGoals", goalId]])}
        />
      </Suspense>
    );
  }

  const full = goal.isCompleted;
  const writes = view === "spent" || view === "back" || view === "account";
  const saved = format(round2(own + (goal.spentSoFar ?? 0)));
  const titles = { ask: full ? "goalEnd.titleFull" : "goalEnd.title", spent: "goalEnd.spent", keep: "goalEnd.keep", back: "goalEnd.back", account: "goalEnd.accTitle" };
  /** What of the goal is freed, and where it is. */
  const freed = (
    <>
      {holding.inBanks > 0.005 && <p className="mb-1">{t("goalEnd.backBank", { amount: format(holding.inBanks) })}</p>}
      {holding.holders.map((h) => (
        <p key={h.name} className="mb-1">
          {t("goalEnd.backHeld", { who: h.name, amount: format(h.amount), card: cardName(h.accountId) })}
        </p>
      ))}
    </>
  );

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {t(titles[view])}
      </ModalHeader>
      <ModalBody>
        <GoalOfDialog goal={goal}>{goal.totalCovered ? t("goalEnd.savedCovered", { amount: saved, covered: format(goal.totalCovered) }) : t("goalEnd.saved", { amount: saved })}</GoalOfDialog>

        {view === "ask" && (
          <>
            <p className={styles.ask}>{t("goalEnd.ask")}</p>
            <ChoiceTiles
              label={t("goalEnd.ask")}
              // Some of it was spent: giving the rest back is the end of it, account and all.
              onOpen={(key: View) => setView(key === "back" && begun ? "account" : key)}
              choices={[
                { key: "spent" as View, icon: "💳", title: t("goalEnd.spent"), hint: t("goalEnd.spentHint") },
                ...(full ? [{ key: "keep" as View, icon: "⏳", title: t("goalEnd.keep"), hint: t("goalEnd.keepHint") }] : []),
                { key: "back" as View, icon: "↩️", title: t("goalEnd.back"), hint: t("goalEnd.backHint") },
              ]}
            />
          </>
        )}

        {view === "keep" && (
          <ChoiceTiles
            label={t("goalEnd.keep")}
            onOpen={(key: "later" | "cushion" | "raise") => (key === "later" ? onClose() : key === "cushion" ? keepAside() : setView("raise"))}
            choices={[
              { key: "later", icon: "⏳", title: t("goalEnd.later"), hint: t("goalEnd.laterHint") },
              ...(goal.categoryId === PUT_ASIDE ? [] : [{ key: "cushion" as const, icon: PUT_ASIDE_ICON, title: t("goalEnd.cushion"), hint: t("goalEnd.cushionHint") }]),
              { key: "raise", icon: "⬆️", title: t("goalEnd.raise"), hint: t("goalEnd.raiseHint") },
            ]}
          />
        )}

        {writes && isLoading && <SkeletonRows count={3} icon={false} />}

        {view === "spent" && !isLoading && <GoalSpentFields spent={spent} onLeave={onClose} />}

        {view === "back" && !isLoading && (
          <div className={styles.note}>
            {freed}
            <p className="mb-0">{t("goalEnd.backStays")}</p>
          </div>
        )}

        {view === "account" && !isLoading && (
          <>
            <GoalAccount goal={goal} transactions={transactions} />
            {own > 0.005 && <div className={styles.note}>{freed}</div>}
          </>
        )}
      </ModalBody>
      <DialogFooter
        back={
          view === "ask" || view === "account" ? (
            <ActionButton intent="cancel" onClick={onClose}>
              {t(full || view === "account" ? "goalEnd.notYet" : "common.cancel")}
            </ActionButton>
          ) : (
            <ActionButton intent="back" onClick={back}>
              ‹ {t("common.back")}
            </ActionButton>
          )
        }
      >
        {writes && (
          <ActionButton intent="save" onClick={submit} disabled={isLoading || (view === "spent" && spend.blocked)}>
            {t(view === "account" ? "goalEnd.close" : view === "back" ? "goalEnd.confirmBack" : "common.save")}
          </ActionButton>
        )}
      </DialogFooter>
    </Modal>
  );
}

export default GoalEndModal;
