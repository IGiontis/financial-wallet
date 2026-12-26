import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle } from "react-icons/fi";

import type { DateFormat } from "../../../shared/utils/dates";
import type { ResolvedOccurrence } from "../plannerActuals";
import styles from "../css/UnconfirmedQuestion.module.css";

/**
 * Asks about money in that has no record but may already sit in the last bank reading (`mayBeInReading`). Until
 * answered the plan leaves it out, rather than count it twice. Stored through `answerUnconfirmed`. Says what the plan does in the meantime.
 */
export function UnconfirmedQuestion({
  occurrence,
  dateFmt,
  onAnswer,
}: {
  occurrence: ResolvedOccurrence;
  dateFmt: DateFormat;
  /** True for "it came", false for "not yet". */
  onAnswer: (arrived: boolean) => void;
}) {
  const { t } = useTranslation();
  // The salary is asked about as "your salary"; every other income by its name.
  const isSalary = !!occurrence.pay;
  const label = occurrence.label;
  const date = dateFmt.format(occurrence.date);
  const arrived = t("planner.unconfirmedArrived");
  const notYet = t("planner.unconfirmedNotYet");
  const question = isSalary ? t("planner.unconfirmedSalary", { date }) : t("planner.unconfirmedOther", { label, date });

  return (
    <div className={styles.ask} role="group" aria-label={question}>
      <div className={styles.askQuestion}>
        <FiAlertTriangle size={17} className={styles.askIcon} aria-hidden />
        <span>{question}</span>
      </div>
      <div className="d-flex flex-wrap gap-2">
        <ActionButton size="sm" intent="confirm" aria-label={`${label} · ${date}: ${arrived}`} onClick={() => onAnswer(true)}>
          {arrived}
        </ActionButton>
        <ActionButton size="sm" intent="cancel" aria-label={`${label} · ${date}: ${notYet}`} onClick={() => onAnswer(false)}>
          {notYet}
        </ActionButton>
      </div>
      <small className={styles.askNote}>{t(isSalary ? "planner.unconfirmedNoteSalary" : "planner.unconfirmedNoteOther")}</small>
    </div>
  );
}

export default UnconfirmedQuestion;
