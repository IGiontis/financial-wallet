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

/** The highest and the lowest month, each in a meaning's colour and with its word (R74). */
export interface MonthMarks {
  high: { tone: "income" | "expense"; word: string };
  low: { tone: "income" | "expense"; word: string };
}

/**
 * A run of months as slim columns over a money scale: the shape of the year at
 * a glance, no figure on any column — a tap opens the month. This month is the
 * full brand, the rest a lighter step of it. `MonthBars` is the one that prints
 * every figure; this one stands where the page only sums up.
 */
export function MonthColumns({ months, formatCurrency, label, onOpen, marks }: { months: MonthColumn[]; formatCurrency: (n: number) => string; label: string; onOpen: (offset: number) => void; marks?: MonthMarks }) {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const narrow = dateFormat("monthNarrow", language);
  const short = dateFormat("monthShort", language);
  const ticks = amountTicks(Math.max(...months.map((m) => m.total), 0), 3);
  const top = ticks[ticks.length - 1] || 1;
  const tick = moneyTickWith(formatCurrency);
  // The highest and the lowest month (the first of equals); none when every month is the same.
  const totals = months.map((m) => m.total);
  const high = marks && totals.length > 1 && Math.max(...totals) !== Math.min(...totals) ? totals.indexOf(Math.max(...totals)) : -1;
  const low = high >= 0 ? totals.indexOf(Math.min(...totals)) : -1;
  const markOf = (offset: number) => (offset === high ? marks!.high : offset === low ? marks!.low : undefined);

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
        {months.map((month, offset) => {
          const mark = markOf(offset);
          const name = mark ? `${month.title} · ${mark.word}` : month.title;
          return (
          <button key={month.start.toISOString()} type="button" className={styles.column} title={name} aria-label={name} onClick={() => onOpen(offset)}>
            <span className={styles.room}>
              <span className={`${styles.fill} ${offset === 0 ? styles.now : ""} ${mark ? styles[mark.tone] : ""}`} style={{ height: `${(month.total / top) * 100}%` }} />
            </span>
            <span className={styles.name} aria-hidden>
              <span className={styles.narrow}>{narrow.format(month.start)}</span>
              <span className={styles.short}>{short.format(month.start)}</span>
            </span>
          </button>
          );
        })}
      </div>
      {/* The colour never alone (rule 14): which month each is, in words. */}
      {high >= 0 && (
        <p className={styles.marks}>
          {[{ at: high, mark: marks!.high }, { at: low, mark: marks!.low }].map(({ at, mark }) => (
            <span key={mark.word} className={styles.markItem}>
              <span className={`${styles.markDot} ${styles[mark.tone]}`} aria-hidden />
              {mark.word}: {months[at].title}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

export default MonthColumns;
