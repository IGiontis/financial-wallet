import { useId } from "react";
import { FiAlertTriangle, FiChevronRight } from "react-icons/fi";
import { MoneyTile } from "./MoneyTile";
import { MonthColumns, MonthColumnsSkeleton, type MonthColumn, type MonthMarks } from "./MonthColumns";
import { Skeleton } from "./Skeletons";
import styles from "../css/PageSummary.module.css";
import { RollingFigure } from "../motion/RollingFigure";
import { useGrow } from "../motion/onArrival";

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
 * «Σύνοψη» of «Πάγια» and «Έσοδα»: how much is left this month, what next month and a usual month come to, and the twelve
 * months ahead. Each card says ONE thing; what is behind a figure opens on a tap.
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
  const across = useGrow("across");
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
            <div ref={across} className={styles.fill} style={{ width: `${Math.min(Math.max(month.donePct, 0), 100)}%` }} />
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
        {tiles.map((tile) => (
          <MoneyTile key={tile.label} {...tile} />
        ))}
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

/** It while the records come: the cards themselves, `titles` the page's own words, `name` this month's. */
export function PageSummarySkeleton({ name, titles }: { name: string; titles: { tiles: [string, string]; ahead: string } }) {
  const now = new Date();
  return (
    <div className={styles.summary} aria-busy>
      <div className={styles.card}>
        <div className={styles.body}>
          <div className={`stat-head ${styles.head}`}>
            <Skeleton width={150} />
            <span className={styles.side}>{name}</span>
          </div>
          <div className={styles.figureButton}>
            <span className={styles.figure}>
              <Skeleton width={130} />
            </span>
          </div>
          <div className={styles.track} />
        </div>
        <div className={styles.line}>
          <span className={styles.lineText}>
            <Skeleton width="70%" />
          </span>
          <span className={styles.lineAmount}>
            <Skeleton width={64} />
          </span>
        </div>
      </div>
      <div className={styles.tiles}>
        {titles.tiles.map((label) => (
          <MoneyTile key={label} label={label} pending bars={{ sub: false }} />
        ))}
      </div>
      <div className={styles.card}>
        <div className={styles.body}>
          <div className={`stat-head ${styles.head}`}>
            <span>{titles.ahead}</span>
            <span className={styles.total}>
              <Skeleton width={84} />
            </span>
          </div>
          <MonthColumnsSkeleton first={new Date(now.getFullYear(), now.getMonth(), 1)} />
        </div>
      </div>
    </div>
  );
}

export default PageSummary;
