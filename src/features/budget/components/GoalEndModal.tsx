import { lazy, Suspense, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles } from "../../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { SteadyScreens } from "../../../shared/components/SteadyScreens";
import { announceSaved, celebrateSave } from "../../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, UpdateInvestmentGoalDTO } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { PUT_ASIDE, PUT_ASIDE_ICON } from "../goalCategory";
import { goalExpenses, type GoalEndRecords } from "../goalEnd";
import { useGoalMoney, useUpdateGoal } from "../useInvestments";
import { GoalAccount } from "./GoalAccount";
import { GoalElsewhere } from "./GoalElsewhere";
import type { MovedMoney } from "./GoalMove";
import { GoalOfDialog } from "./GoalOfDialog";
import { GoalSpentFields } from "./GoalSpentFields";
import { GoalRefundFields } from "./GoalRefundFields";
import { useGoalRefund } from "./useGoalRefund";
import { useGoalSpent } from "./useGoalSpent";
import styles from "./css/GoalEnd.module.css";

const EditGoalModal = lazy(() => import("../EditGoalModal"));

type View = "ask" | "spent" | "keep" | "back" | "off" | "raise" | "account" | "elsewhere";

/**
 * A goal that filled — or that its owner calls done — asks what becomes of the
 * money (DECISIONS `[goal:done]`): spent (a new expense, or ones already
 * written), staying put, gone elsewhere (`GoalElsewhere`), or available again.
 * Only the user's own money: what someone else paid was spent the day they paid.
 *
 * Full and spent from already, it opens on the account of that instead — unless
 * it has only just filled (`justFilled`). What is left over there is asked
 * about too: available again, or elsewhere.
 *
 * It did not happen after all («Δεν έγινε τελικά»): what it had already paid is
 * asked about first (`GoalRefundFields`), then all of the rest is free.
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
  /** What it had paid already, asked about only if it did not happen. */
  const refund = useGoalRefund(goal);
  const [opened, setView] = useState<View>();
  /** Where «Δεν έγινε τελικά» was pressed: Back returns there. */
  const [offFrom, setOffFrom] = useState<"ask" | "account">("ask");
  const openOff = (from: "ask" | "account") => {
    setOffFrom(from);
    setView("off");
  };
  /** Of the account: where what is left goes. */
  const [leftGoes, setLeftGoes] = useState<"back" | "elsewhere">();
  const begun = (goal.spentSoFar ?? 0) > 0 || goalExpenses(goal, transactions).length > 0;
  const view = opened ?? (begun && !justFilled && (goal.isCompleted || own <= 0.005) ? "account" : "ask");

  const done = (said: string, milestone = false) => {
    toast.success(said);
    celebrateSave({ kind: "edit", collection: "investmentGoals", id: goal.id, milestone });
    onClose();
  };
  const save = (records: GoalEndRecords, said: string, milestone = false) => {
    void saveWithoutWaiting(goalMoney, { goalId: goal.id, records }, () => toast.error(t("goalEnd.failed")), [["investmentGoals", goal.id]]);
    done(said, milestone);
  };
  const saveMoved = ({ records, place, amount, settles }: MovedMoney) => {
    save(records, t("goalEnd.doneMoved", { amount: format(amount), name: place.name }), settles);
    // The other goal may have filled with it: `GoalFilled` asks about that one too.
    if (place.kind === "goal") announceSaved("investmentGoals", place.id);
  };

  const leftOver = own > 0.005;
  const submit = () => {
    if (view === "account" && leftOver && !leftGoes) return spent.setTried(true);
    if (view === "account" && leftOver && leftGoes === "elsewhere") return setView("elsewhere");
    if (view === "account") return save(spent.endWith({ how: "done", date: spent.today() }), t("goalEnd.doneAccount", { name: goal.name }));
    if (view === "off") {
      if (!refund.ready) return refund.setTried(true);
      const givenBack = refund.records();
      const records = spent.endWith({ how: "back", date: spent.today() }, refund.after(givenBack));
      return save({ ...records, refund: givenBack }, t("goalEnd.doneBack", { amount: format(records.ended.saved) }));
    }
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
    refund.setTried(false);
    setView(offFrom);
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

  if (view === "elsewhere") {
    return (
      <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
        <SteadyScreens step={view} />
        <GoalElsewhere goal={goal} onBack={() => setView(leftGoes ? "account" : "ask")} onSave={saveMoved} onClose={onClose} />
      </Modal>
    );
  }

  const full = goal.isCompleted;
  const writes = view === "spent" || view === "back" || view === "off" || view === "account";
  const saved = format(round2(own + (goal.spentSoFar ?? 0)));
  const titles = { ask: full ? "goalEnd.titleFull" : "goalEnd.title", spent: "goalEnd.spent", keep: "goalEnd.keep", back: "goalEnd.back", off: "goalEnd.off", account: "goalEnd.accTitle" };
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
      <SteadyScreens step={view} />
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
              onOpen={(key: View) => {
                if (key === "off") return openOff("ask");
                if (key !== "back" || !begun) return setView(key);
                setLeftGoes("back");
                setView("account");
              }}
              choices={[
                { key: "spent" as View, icon: "💳", title: t("goalEnd.spent"), hint: t("goalEnd.spentHint") },
                ...(full ? [{ key: "keep" as View, icon: "⏳", title: t("goalEnd.keep"), hint: t("goalEnd.keepHint") }] : []),
                ...(leftOver ? [{ key: "elsewhere" as View, icon: "↪️", title: t("goalEnd.elsewhere"), hint: t("goalEnd.elsewhereHint") }] : []),
                { key: "back" as View, icon: "↩️", title: t("goalEnd.back"), hint: t("goalEnd.backHint") },
                ...(refund.asked ? [{ key: "off" as View, icon: "🚫", title: t("goalEnd.off"), hint: t("goalEnd.offHint") }] : []),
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

        {view === "off" && !isLoading && (
          <>
            <GoalRefundFields refund={refund} />
            <div className={`${styles.note} mt-3`}>
              {freed}
              <p className="mb-0">{t("goalEnd.backStays")}</p>
            </div>
          </>
        )}

        {view === "account" && !isLoading && (
          <>
            <GoalAccount goal={goal} transactions={transactions} />
            {leftOver && (
              <>
                <p className={styles.ask}>
                  {t("goalEnd.askLeft", { amount: format(own) })}
                  <RequiredMark />
                </p>
                <ChoiceTiles
                  label={t("goalEnd.askLeft", { amount: format(own) })}
                  required
                  value={leftGoes ?? null}
                  onPick={setLeftGoes}
                  choices={[
                    { key: "back", icon: "↩️", title: t("goalEnd.back"), hint: t("goalEnd.backHint") },
                    { key: "elsewhere", icon: "↪️", title: t("goalEnd.elsewhere"), hint: t("goalEnd.elsewhereHint") },
                  ]}
                />
                {leftGoes === "back" && <div className={`${styles.note} mt-3`}>{freed}</div>}
                {spent.tried && !leftGoes && <div className="invalid-feedback d-block">{t("goalEnd.pickLeft")}</div>}
              </>
            )}
            {refund.asked && (
              <ActionButton intent="link" className="px-0 mt-2" onClick={() => openOff("account")}>
                {t("goalEnd.offInstead")}
              </ActionButton>
            )}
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
          <ActionButton intent={view === "account" && leftOver && leftGoes === "elsewhere" ? "next" : "save"} onClick={submit} disabled={isLoading || (view === "off" && refund.isLoading) || (view === "spent" && spend.blocked)}>
            {view === "account" && leftOver && leftGoes === "elsewhere" ? `${t("common.next")} ›` : t(view === "account" || view === "off" ? "goalEnd.close" : view === "back" ? "goalEnd.confirmBack" : "common.save")}
          </ActionButton>
        )}
      </DialogFooter>
    </Modal>
  );
}

export default GoalEndModal;
