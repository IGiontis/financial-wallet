import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { FiMinus, FiPlus } from "react-icons/fi";
import { ActionButton } from "../../shared/buttons";
import { ChoiceTiles } from "../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { SteadyScreens } from "../../shared/components/SteadyScreens";
import { FORM_MODAL, moneyToneHead } from "../../shared/components/formModal";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../shared/types/IndexTypes";
import { WizardSteps } from "../transactions/components/WizardSteps";
import wizard from "../transactions/components/css/TransactionWizard.module.css";
import { GoalMoneyWizard } from "./GoalMoneyWizard";
import { collected, ownSaved } from "./goalHolding";
import { useGoalMoneyChoices, waysOf, type GoalMoneyChoices, type GoalMoneyKind, type GoalMoneyWay } from "./goalMoneyChoices";

const PICKS = ["way", "which"] as const;
/** The steps of the wizard after these, for the rail: an investment is not asked what became of the money. */
const REST: Record<GoalMoneyKind, readonly string[]> = { goal: ["use", "card", "when", "amount", "review"], investment: ["card", "when", "amount", "review"] };

/** `goal` is kept as it was when chosen: its own save may take it off the list while the window closes. */
interface Picked {
  way: GoalMoneyWay | null;
  goal: InvestmentGoalWithStats | null;
}

/** With one answer only, it is taken as given; its step on the rail still opens it. */
const pick = (choices: GoalMoneyChoices, way: GoalMoneyWay | undefined): Picked => ({ way: way ?? null, goal: way && choices[way].length === 1 ? choices[way][0] : null });

/**
 * «Στόχος» or «Επένδυση» of «Νέα συναλλαγή»: in or out, then which one, as the first two steps of the wizard its own page
 * opens, all in one window.
 */
export default function GoalMoneyPick({ of, onClose, onBack }: { of: GoalMoneyKind; onClose: () => void; onBack: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const choices = useGoalMoneyChoices()[of];
  const ways = waysOf(choices);
  const [{ way, goal }, setPicked] = useState<Picked>(() => pick(choices, ways.length === 1 ? ways[0] : undefined));

  const label = (step: string) => (step === "way" ? t("goalMoney.stepWay") : step === "which" ? t(`goalMoney.name.${of}`) : t(`goalWizard.step_${step}${step === "use" && way !== "withdrawal" ? "_in" : ""}`));
  const goTo = (step: string) => setPicked({ way: step === "way" ? null : way, goal: null });
  const ask = way ? t(`goalMoney.which.${way}`) : t("goalMoney.askWay");

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <SteadyScreens step={goal ? "wizard" : "pick"} depth={goal ? 1 : 0} />
      {way && goal ? (
        <GoalMoneyWizard goal={goal} kind={way} onClose={onClose} before={{ steps: PICKS, label, onGo: goTo }} />
      ) : (
        <>
          <ModalHeader className={moneyToneHead(way ? (way === "deposit" ? "expense" : "income") : undefined)} toggle={onClose}>
            {way ? t(`goalMoney.title.${of}.${way}`) : t(`goalMoney.name.${of}`)}
          </ModalHeader>
          <ModalBody>
            <WizardSteps steps={[...PICKS, ...REST[of]]} current={way ? "which" : "way"} onGo={goTo} label={label} />
            <p className={wizard.prompt}>
              {ask}
              <RequiredMark />
            </p>
            {way ? (
              <ChoiceTiles
                key="which"
                label={ask}
                onOpen={(id) => setPicked({ way, goal: choices[way].find((one) => one.id === id) ?? null })}
                choices={choices[way].map((one) => ({ key: one.id, icon: one.icon ?? "💰", title: one.name, hint: t(`goalMoney.holds.${way}`, { amount: format(way === "deposit" ? collected(one) : ownSaved(one)) }) }))}
              />
            ) : (
              <ChoiceTiles
                key="way"
                label={ask}
                onOpen={(one) => setPicked(pick(choices, one))}
                choices={ways.map((one) => ({ key: one, icon: one === "deposit" ? <FiPlus /> : <FiMinus />, title: t(`goalMoney.way.${one}`), hint: t(`goalMoney.wayHint.${of}.${one}`) }))}
              />
            )}
          </ModalBody>
          <DialogFooter
            back={
              <ActionButton intent="back" onClick={way ? () => goTo("way") : onBack}>
                ‹ {t("common.back")}
              </ActionButton>
            }
          />
        </>
      )}
    </Modal>
  );
}
