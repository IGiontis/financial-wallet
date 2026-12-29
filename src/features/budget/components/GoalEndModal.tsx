import { lazy, Suspense, useRef, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles, type ChoiceTile } from "../../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { SkeletonForm, SkeletonRows } from "../../../shared/components/Skeletons";
import { announceSaved, celebrateSave } from "../../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, UpdateInvestmentGoalDTO } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { WizardSteps } from "../../transactions/components/WizardSteps";
import { PUT_ASIDE, PUT_ASIDE_ICON } from "../goalCategory";
import type { Place } from "../goalElsewhere";
import { goalExpenses, type GoalEndRecords } from "../goalEnd";
import { useGoalMoney, useUpdateGoal } from "../useInvestments";
import { GoalAccount } from "./GoalAccount";
import { GoalElsewhere } from "./GoalElsewhere";
import { GoalEndCheck } from "./GoalEndCheck";
import type { MovedMoney } from "./GoalMove";
import { GoalOfDialog } from "./GoalOfDialog";
import { GoalSpentFields } from "./GoalSpentFields";
import { GoalRefundFields } from "./GoalRefundFields";
import { useGoalRefund } from "./useGoalRefund";
import { useGoalSpent } from "./useGoalSpent";
import styles from "./css/GoalEnd.module.css";

const EditGoalModal = lazy(() => import("../EditGoalModal"));

/** What the user says became of the money. */
type Answer = "spent" | "keep" | "elsewhere" | "back" | "off";
type Step = "what" | "how" | "check";

/** The steps each answer takes: keeping the money writes nothing to check, giving it back asks nothing more. */
const STEPS: Record<Answer, readonly Step[]> = {
  spent: ["what", "how", "check"],
  elsewhere: ["what", "how", "check"],
  off: ["what", "how", "check"],
  back: ["what", "check"],
  keep: ["what", "how"],
};

/**
 * Asks what becomes of the user's own money in a goal that filled or is called done (DECISIONS `[goal:done]`), in steps: all
 * it gathered and the answer, what the answer needs, the check. Closing it, or «not yet», writes nothing. Full and already
 * spent from, it is ending: the first step is its whole account, unless `justFilled`; with nothing left in it, the only one.
 */
export function GoalEndModal({ goal, justFilled = false, onClose }: { goal: InvestmentGoalWithStats; justFilled?: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const goalMoney = useGoalMoney();
  const updateGoal = useUpdateGoal();
  const spent = useGoalSpent(goal);
  const { own, transactions } = spent;
  /** What it had paid already, asked about only if it did not happen. */
  const refund = useGoalRefund(goal);
  const [answer, setAnswer] = useState<Answer>();
  const isLoading = spent.isLoading || (answer === "off" && refund.isLoading);
  /** What was typed under «Τα ξόδεψα» stops only that answer. */
  const spend = answer === "spent" ? spent.spend : { blocked: false };
  const [opened, setStep] = useState<Step>("what");
  const [tried, setTried] = useState(false);
  /** Going elsewhere: where to, and whether that asks something or is at its check. */
  const [place, setPlace] = useState<Place>();
  const [moveStep, setMoveStep] = useState<"how" | "check">("how");
  const [raising, setRaising] = useState(false);
  const raised = useRef(false);
  const [foot, setFoot] = useState<HTMLElement | null>(null);

  const leftOver = own > 0.005;
  const begun = (goal.spentSoFar ?? 0) > 0 || goalExpenses(goal, transactions).length > 0;
  const ending = begun && !justFilled && (goal.isCompleted || !leftOver);
  const full = goal.isCompleted;
  const step = opened === "how" && answer === "elsewhere" && place ? moveStep : opened;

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
  const closeAsDone = () => save(spent.endWith({ how: "done", date: spent.today() }), t("goalEnd.doneAccount", { name: goal.name }));

  /** An answer that stopped being enough while its check was open (an expense gone, a balance changed) is asked again. */
  const submit = () => {
    if (answer === "spent" && !spent.canSave) {
      goTo("how");
      return spent.setTried(true);
    }
    if (answer === "off" && !refund.ready) {
      goTo("how");
      return refund.setTried(true);
    }
    if (answer === "off") {
      const givenBack = refund.records();
      const records = spent.endWith({ how: "back", date: spent.today() }, refund.after(givenBack));
      return save({ ...records, refund: givenBack }, t("goalEnd.doneBack", { amount: format(round2(own + refund.back)) }));
    }
    // Some of it was spent: giving the rest back is the end of it, not «it didn't happen».
    if (answer === "back") return begun ? closeAsDone() : save(spent.endWith({ how: "back", date: spent.today() }), t("goalEnd.doneBack", { amount: format(own) }));
    const records = spent.closeRecords();
    save(records, spent.written ? t("goalEnd.doneWritten", { name: goal.name }) : t("goalEnd.doneSpent", { amount: format(records.ended.spent), name: goal.name }));
  };

  const goTo = (to: Step) => {
    setTried(false);
    spent.setTried(false);
    refund.setTried(false);
    setPlace(undefined);
    setMoveStep("how");
    // Asked again, it has no answer until one is given; what was filled in after it stays.
    if (to === "what") setAnswer(undefined);
    setStep(to);
  };
  const next = () => {
    if (step === "what") {
      if (!answer) return setTried(true);
      return goTo(STEPS[answer][1]);
    }
    if (answer === "spent" && !spent.canSave) return spent.setTried(true);
    if (answer === "off" && !refund.ready) return refund.setTried(true);
    goTo("check");
  };

  const keepAside = () => {
    void saveWithoutWaiting(updateGoal, { goalId: goal.id, data: { categoryId: PUT_ASIDE } }, () => toast.error(t("goals.updateFailed")), [["investmentGoals", goal.id]]);
    done(t("goalEnd.doneCushion", { name: goal.name }));
  };

  if (raising) {
    return (
      <Suspense fallback={null}>
        <EditGoalModal
          goal={goal}
          isOpen
          startAt="target"
          // Cancelled, back to the question it was opened from.
          onClose={() => (raised.current ? onClose() : setRaising(false))}
          onSubmit={(goalId: string, data: UpdateInvestmentGoalDTO) => {
            raised.current = true;
            return saveWithoutWaiting(updateGoal, { goalId, data }, () => toast.error(t("goals.updateFailed")), [["investmentGoals", goalId]]);
          }}
        />
      </Suspense>
    );
  }

  /** Nothing left to ask about: its account, and it closes. */
  const only = ending && !leftOver && !answer;
  const question = ending ? t("goalEnd.askLeft", { amount: format(own) }) : t("goalEnd.ask");
  const choices: ChoiceTile<Answer>[] = [
    ...(ending ? [] : [{ key: "spent" as const, icon: "💳", title: t("goalEnd.spent"), hint: t("goalEnd.spentHint") }]),
    ...(full && !ending ? [{ key: "keep" as const, icon: "⏳", title: t("goalEnd.keep"), hint: t("goalEnd.keepHint") }] : []),
    ...(leftOver ? [{ key: "elsewhere" as const, icon: "↪️", title: t("goalEnd.elsewhere"), hint: t("goalEnd.elsewhereHint") }] : []),
    { key: "back", icon: "↩️", title: t("goalEnd.back"), hint: t("goalEnd.backHint") },
    ...(refund.asked ? [{ key: "off" as const, icon: "🚫", title: t("goalEnd.off"), hint: t("goalEnd.offHint") }] : []),
  ];

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {t(ending ? "goalEnd.accTitle" : full ? "goalEnd.titleFull" : "goalEnd.title")}
      </ModalHeader>
      <ModalBody>
        {!only && <WizardSteps steps={answer ? STEPS[answer] : STEPS.spent} current={step} onGo={goTo} label={(s) => t(`goalEnd.step_${s}`)} large />}

        {step === "what" && (
          <>
            {isLoading ? <SkeletonRows count={3} icon={false} sub={false} /> : <GoalAccount goal={goal} transactions={transactions} over={ending} />}
            {only ? (
              refund.asked && (
                <ActionButton
                  intent="link"
                  className="px-0 mt-2"
                  onClick={() => {
                    setAnswer("off");
                    setStep("how");
                  }}
                >
                  {t("goalEnd.offInstead")}
                </ActionButton>
              )
            ) : (
              <>
                <p className={`${styles.ask} mt-3`}>
                  {question}
                  <RequiredMark />
                </p>
                <ChoiceTiles label={question} required value={answer ?? null} onPick={setAnswer} choices={choices} />
                {tried && !answer && <div className="invalid-feedback d-block">{t("goalEnd.pickWhat")}</div>}
              </>
            )}
          </>
        )}

        {step !== "what" && answer === "elsewhere" && (
          <GoalElsewhere goal={goal} place={place} onPlace={(to) => (to ? setPlace(to) : goTo("how"))} onBack={() => goTo("what")} onSave={saveMoved} onClose={onClose} onStep={setMoveStep} foot={foot} />
        )}

        {step === "how" && answer !== "elsewhere" && (
          <>
            <GoalOfDialog goal={goal}>{t("goalEnd.to.has", { amount: format(own) })}</GoalOfDialog>
            {answer === "keep" ? (
              <ChoiceTiles
                label={t("goalEnd.keep")}
                onOpen={(key: "later" | "cushion" | "raise") => (key === "later" ? onClose() : key === "cushion" ? keepAside() : setRaising(true))}
                choices={[
                  { key: "later", icon: "⏳", title: t("goalEnd.later"), hint: t("goalEnd.laterHint") },
                  ...(goal.categoryId === PUT_ASIDE ? [] : [{ key: "cushion" as const, icon: PUT_ASIDE_ICON, title: t("goalEnd.cushion"), hint: t("goalEnd.cushionHint") }]),
                  { key: "raise", icon: "⬆️", title: t("goalEnd.raise"), hint: t("goalEnd.raiseHint") },
                ]}
              />
            ) : isLoading ? (
              <SkeletonForm />
            ) : answer === "off" ? (
              <GoalRefundFields refund={refund} />
            ) : (
              <GoalSpentFields spent={spent} onLeave={onClose} />
            )}
          </>
        )}

        {step === "check" && (answer === "spent" || answer === "back" || answer === "off") && <GoalEndCheck goal={goal} how={answer} spent={spent} refund={refund} begun={begun} onGo={() => goTo("how")} />}
      </ModalBody>
      {answer === "elsewhere" && step !== "what" ? (
        <div ref={setFoot} style={{ display: "contents" }} />
      ) : (
        <DialogFooter
          back={
            step === "what" ? (
              <ActionButton intent="cancel" onClick={onClose}>
                {t(full || ending ? "goalEnd.notYet" : "common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" onClick={() => goTo(step === "check" && answer !== "back" ? "how" : "what")}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {only ? (
            <ActionButton intent="save" onClick={closeAsDone} disabled={isLoading}>
              {t("goalEnd.close")}
            </ActionButton>
          ) : step === "check" ? (
            <ActionButton intent="save" onClick={submit} disabled={isLoading}>
              {t("common.save")}
            </ActionButton>
          ) : (
            !(answer === "keep" && step === "how") && (
              <ActionButton intent="next" onClick={next} disabled={isLoading || (step === "how" && spend.blocked)}>
                {t("common.next")} ›
              </ActionButton>
            )
          )}
        </DialogFooter>
      )}
    </Modal>
  );
}

export default GoalEndModal;
