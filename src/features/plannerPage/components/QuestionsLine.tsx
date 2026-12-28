import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiChevronRight } from "react-icons/fi";
import styles from "../css/PlannerPage.module.css";

/** «2 έσοδα θέλουν απάντηση»: the pay the plan waits to be told about, folded to one line that opens the questions. */
export function QuestionsLine({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <button type="button" className={styles.questionsLine} onClick={onOpen}>
      <FiAlertTriangle size={14} aria-hidden />
      <span className="flex-grow-1 text-start">{t("planner.questionsWaiting", { count })}</span>
      <FiChevronRight size={14} aria-hidden />
    </button>
  );
}

export default QuestionsLine;
