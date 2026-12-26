import { useMemo, useState } from "react";
import { ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles, type ChoiceTile } from "../../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { moneyToneHead } from "../../../shared/components/formModal";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { formatRecordDay } from "../../../shared/utils/dates";
import { useBills } from "../../bills/useBills";
import { useDebts } from "../../debts/useDebts";
import { PLACE_KINDS, placesFor, type Place } from "../goalElsewhere";
import { ownSaved } from "../goalHolding";
import { useInvestmentGoals } from "../useInvestments";
import { GoalMove, PLACE_ICONS, type MovedMoney } from "./GoalMove";
import { GoalOfDialog } from "./GoalOfDialog";
import styles from "./css/GoalEnd.module.css";

/** «Πού πάνε;»: every debt, bill, goal and investment the money can go to, in one list; a tap goes on to that one (`GoalMove`). */
export function GoalElsewhere({ goal, onBack, onSave, onClose }: { goal: InvestmentGoalWithStats; onBack: () => void; onSave: (moved: MovedMoney) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { format } = useCurrencyConverter();
  const { data: debts, isLoading: debtsLoading } = useDebts();
  const { data: bills, isLoading: billsLoading } = useBills();
  const { data: goals, isLoading: goalsLoading } = useInvestmentGoals();
  const loading = debtsLoading || billsLoading || goalsLoading;
  const places = useMemo(() => placesFor(goal.id, { debts: debts ?? [], bills: bills ?? [], goals }), [goal.id, debts, bills, goals]);
  const [chosen, setChosen] = useState<Place>();

  if (chosen) return <GoalMove goal={goal} place={chosen} onBack={() => setChosen(undefined)} onSave={onSave} onClose={onClose} />;

  const hint = (place: Place) => {
    if (place.kind === "debt") {
      const { person, remaining } = place.debt;
      return person === place.name ? t("goalEnd.to.owes", { amount: format(remaining) }) : t("goalEnd.to.owesTo", { who: person, amount: format(remaining) });
    }
    if (place.kind === "bill") {
      const { amount, date, isLate } = place.next;
      return date ? t(isLate ? "goalEnd.to.wasDue" : "goalEnd.to.due", { amount: format(amount), date: formatRecordDay(date, i18n.resolvedLanguage) }) : format(amount);
    }
    return place.kind === "goal" ? t("goalEnd.to.missing", { amount: format(place.goal.remaining ?? 0) }) : t("goalEnd.to.invested", { amount: format(place.goal.totalSaved) });
  };
  const tile = (place: Place): ChoiceTile<string> => ({ key: place.id, icon: PLACE_ICONS[place.kind], title: place.name, hint: hint(place) });
  const groups = PLACE_KINDS.filter((kind) => places[kind].length > 0);

  return (
    <>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {t("goalEnd.to.ask")}
      </ModalHeader>
      <ModalBody>
        <GoalOfDialog goal={goal}>{t("goalEnd.to.has", { amount: format(ownSaved(goal)) })}</GoalOfDialog>
        {loading ? (
          <SkeletonRows count={4} />
        ) : groups.length === 0 ? (
          <p className="mb-0">{t("goalEnd.to.nowhere")}</p>
        ) : (
          <div className={styles.places}>
            {groups.map((kind) => (
              <section key={kind}>
                <h3 className={styles.group}>{t(`goalEnd.to.${kind}Group`)}</h3>
                <ChoiceTiles label={t(`goalEnd.to.${kind}Group`)} choices={places[kind].map(tile)} onOpen={(id) => setChosen(places[kind].find((p) => p.id === id))} />
              </section>
            ))}
          </div>
        )}
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="back" onClick={onBack}>
            ‹ {t("common.back")}
          </ActionButton>
        }
      />
    </>
  );
}
