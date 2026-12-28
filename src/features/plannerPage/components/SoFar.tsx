import { useTranslation } from "react-i18next";
import type { MoneySoFar } from "../planMonthView";
import styles from "../css/PlannerPage.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

/** What the month under way has already brought and taken: the plan counts from today, so this is beside its figures, never in them. */
export function SoFar({ soFar, note = false, formatCurrency }: { soFar: MoneySoFar; /** Says where that money is now. */ note?: boolean; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  return (
    <span className={styles.soFar}>
      <span>
        {t("planner.cameAlready")}{" "}
        <span className={styles.flowRowIncome}>
          <RollingFigure>{`${soFar.in > 0 ? "+" : ""}${formatCurrency(soFar.in)}`}</RollingFigure>
        </span>
      </span>
      <span>
        {t("planner.wentAlready")}{" "}
        <span className={styles.flowRowExpense}>
          <RollingFigure>{`${soFar.out > 0 ? "−" : ""}${formatCurrency(soFar.out)}`}</RollingFigure>
        </span>
      </span>
      {note && <span className={styles.soFarNote}>{t("planner.alreadyInYourMoney")}</span>}
    </span>
  );
}

export default SoFar;
