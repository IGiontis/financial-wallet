import { useId } from "react";
import { FiAlertTriangle, FiChevronRight } from "react-icons/fi";
import { MonthColumns, type MonthColumn, type MonthMarks } from "./MonthColumns";
import styles from "../css/PageSummary.module.css";
import { RollingFigure } from "../motion/RollingFigure";

/** The one line under the bar: what is late, or what comes next. */
export interface SummaryLine {
  text: string;
  amount: string;
  /** Late: the warning sign and the late colour. */
  late?: boolean;
  onOpen: () => void;
}

export interface SummaryTile {
  label: string;
  value: string;
  onOpen?: () => void;
}

/**
 * «Σύνοψη» of «Πάγια» and «Έσοδα» (owner's «Α», R57, 2026-12-14 — «απλοποίησε τις κάρτες, να μην έχουν
 * υπερβολική πληροφορία»): three answers and nothing else. How much is left this month, what next month
 * and a usual month come to, and the twelve months ahead. Each card says ONE thing; what is behind a
 * figure opens on a tap, and every detail stays on the section's other pages.
 */
export function PageSummary({
  month,
  tiles,
  ahead,
}: {
  month: {
    title: string;
    /** «Δεκέμβριος», at the title's far end. */
    name: string;
    amount: string;
    /** «από 632,19 €» — left out when there is nothing to set the figure against. */
    of?: string;
    tone: "expense" | "goal" | "income";
    /** 0–100: how much of the month is done. */
    donePct: number;
    barLabel: string;
    onOpen: () => void;
    openLabel: string;
    line?: SummaryLine;
  };
  tiles: SummaryTile[];
  ahead: { title: string; total: string; months: MonthColumn[]; formatCurrency: (n: number) => string; onOpen: (offset: number) => void; marks?: MonthMarks };
}) {
  const monthTitle = useId();
  const aheadTitle = useId();

  return (
    <div className={styles.summary}>
      <section className={styles.card} aria-labelledby={monthTitle}>
        <div className={styles.body}>
          <div className={`stat-head ${styles.head}`}>
            <span id={monthTitle}>{month.title}</span>
            <span className={styles.side}>{month.name}</span>
          </div>
          <button type="button" className={styles.figureButton} onClick={month.onOpen} title={month.openLabel}>
            <span className={`${styles.figure} ${styles[month.tone]}`}><RollingFigure>{month.amount}</RollingFigure></span>{" "}
            {month.of && <span className={styles.of}>{month.of}</span>}
            <FiChevronRight className={styles.opens} aria-hidden />
          </button>
          <div className={styles.track} role="progressbar" aria-label={month.barLabel} aria-valuenow={Math.round(month.donePct)} aria-valuemin={0} aria-valuemax={100}>
            <div className={styles.fill} style={{ width: `${Math.min(Math.max(month.donePct, 0), 100)}%` }} />
          </div>
        </div>
        {month.line && (
          <button type="button" className={`${styles.line} ${month.line.late ? styles.late : ""}`} onClick={month.line.onOpen}>
            {month.line.late && <FiAlertTriangle className={styles.lineIcon} aria-hidden />}
            <span className={styles.lineText}>{month.line.text}</span>{" "}
            <span className={styles.lineAmount}>{month.line.amount}</span>
            <FiChevronRight className={styles.opens} aria-hidden />
          </button>
        )}
      </section>

      <div className={styles.tiles}>
        {tiles.map((tile) => {
          const body = (
            <>
              <span className={styles.tileLabel}>{tile.label}</span>{" "}
              <span className={styles.tileValue}><RollingFigure>{tile.value}</RollingFigure></span>
            </>
          );
          return tile.onOpen ? (
            <button key={tile.label} type="button" className={`${styles.tile} ${styles.tilePressable}`} onClick={tile.onOpen}>
              {body}
            </button>
          ) : (
            <div key={tile.label} className={styles.tile}>
              {body}
            </div>
          );
        })}
      </div>

      <section className={styles.card} aria-labelledby={aheadTitle}>
        <div className={styles.body}>
          <div className={`stat-head ${styles.head}`}>
            <span id={aheadTitle}>{ahead.title}</span>
            <span className={styles.total}><RollingFigure>{ahead.total}</RollingFigure></span>
          </div>
          <MonthColumns months={ahead.months} formatCurrency={ahead.formatCurrency} label={ahead.title} onOpen={ahead.onOpen} marks={ahead.marks} />
        </div>
      </section>
    </div>
  );
}

export default PageSummary;
