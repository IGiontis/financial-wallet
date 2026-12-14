import { useTranslation } from "react-i18next";
import { amountTicks, moneyTickWith } from "../../features/analytics/components/chartTheme";
import { dateFormat } from "../utils/dates";
import styles from "../css/MonthColumns.module.css";

export interface MonthColumn {
  /** First day of the month. */
  start: Date;
  total: number;
  /** «Ιανουάριος — 581,01 €»: the column's name for a screen reader and a pointer. */
  title: string;
}

/**
 * A run of months as slim columns over a money scale: the shape of the year at
 * a glance, no figure on any column — a tap opens the month. This month is the
 * full brand, the rest a lighter step of it. `MonthBars` is the one that prints
 * every figure; this one stands where the page only sums up.
 */
export function MonthColumns({ months, formatCurrency, label, onOpen }: { months: MonthColumn[]; formatCurrency: (n: number) => string; label: string; onOpen: (offset: number) => void }) {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const narrow = dateFormat("monthNarrow", language);
  const short = dateFormat("monthShort", language);
  const ticks = amountTicks(Math.max(...months.map((m) => m.total), 0), 3);
  const top = ticks[ticks.length - 1] || 1;
  const tick = moneyTickWith(formatCurrency);

  return (
    <div className={styles.chart} role="group" aria-label={label}>
      <div className={styles.scale} aria-hidden>
        {ticks.map((value) => (
          <span key={value} className={styles.guide} style={{ bottom: `${(value / top) * 100}%` }}>
            <span className={styles.tick}>{tick(value)}</span>
          </span>
        ))}
      </div>
      <div className={styles.columns}>
        {months.map((month, offset) => (
          <button key={month.start.toISOString()} type="button" className={styles.column} title={month.title} aria-label={month.title} onClick={() => onOpen(offset)}>
            <span className={styles.room}>
              <span className={`${styles.fill} ${offset === 0 ? styles.now : ""}`} style={{ height: `${(month.total / top) * 100}%` }} />
            </span>
            <span className={styles.name} aria-hidden>
              <span className={styles.narrow}>{narrow.format(month.start)}</span>
              <span className={styles.short}>{short.format(month.start)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default MonthColumns;
