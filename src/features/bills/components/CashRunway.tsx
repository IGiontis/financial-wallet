import { useTranslation } from "react-i18next";
import { FiLock } from "react-icons/fi";
import { type CashCheckpoint, URGENT_DAYS } from "../billsUtils";
import { dateFormat, daysBetween } from "../../../shared/utils/dates";
import styles from "../css/BillsPage.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

/**
 * The three nearest deadlines with a running total: what the account needs, and by which day. Deadlines, not due dates: a
 * bill past its due date with three weeks of grace does not need the money today.
 */
export function CashRunway({ checkpoints, formatCurrency, onOpen }: { checkpoints: CashCheckpoint[]; formatCurrency: (n: number) => string; onOpen: (index: number) => void }) {
  const { t, i18n } = useTranslation();

  const dateFmt = dateFormat("dayShort", i18n.resolvedLanguage ?? "en");

  if (checkpoints.length === 0) return null;

  return (
    <div className={styles.runway}>
      {checkpoints.map((checkpoint, index) => {
        // Colour tracks time pressure, not strictness: nearly every list has a strict bill in it, so all three would be amber. The
        // lock icon carries strictness instead.
        const daysAway = daysBetween(new Date(), checkpoint.date);
        const color = checkpoint.overdue ? "var(--expense-text)" : daysAway <= URGENT_DAYS ? "var(--goal-text)" : "var(--color-text-primary)";

        return (
          // A button: which bills make the figure, and how much each, is one tap away.
          <button key={checkpoint.date.toISOString()} type="button" className={`${styles.runwayBox} ${styles.runwayBoxTappable}`} onClick={() => onOpen(index)}>
            <div className={styles.runwayDate}>{checkpoint.overdue ? t("bills.runwayNow") : t("bills.runwayBy", { date: dateFmt.format(checkpoint.date) })}</div>
            <div className={styles.runwayAmount} style={{ color }}>
              <RollingFigure>{formatCurrency(checkpoint.cumulative)}</RollingFigure>
            </div>
            <div className={styles.runwayNote}>
              {checkpoint.strictCount > 0 && <FiLock size={9} className="me-1" style={{ verticalAlign: "-1px", color: "var(--expense-text)" }} aria-hidden />}
              {t("bills.runwayBillCount", { count: checkpoint.cumulativeCount })}
            </div>
          </button>
        );
      })}
    </div>
  );
}
