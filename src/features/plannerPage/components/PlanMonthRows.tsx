import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { PlanPeriod } from "../plannerUtils";
import { monthRows } from "../monthRows";
import styles from "../css/PlannerPage.module.css";
import { dateFormat } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/** One month to a row: where it starts and ends, what came in and went out as two bars on one shared length, and what it left. */
export function PlanMonthRows({ periods, opening, formatCurrency, locale }: { periods: PlanPeriod[]; opening: number; formatCurrency: (n: number) => string; locale: string }) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const monthFmt = useMemo(() => dateFormat("monthYear", locale), [locale]);
  const shortFmt = useMemo(() => dateFormat("monthShort", locale), [locale]);

  const rows = useMemo(
    () =>
      monthRows(periods, opening, (period) =>
        period.key.includes("Q") ? `${shortFmt.format(period.start)} — ${monthFmt.format(new Date(period.start.getFullYear(), period.start.getMonth() + 2, 1))}` : monthFmt.format(period.start),
      ),
    [periods, opening, monthFmt, shortFmt],
  );
  // One length for every bar on the page, so a month's bars can be compared with another's.
  const longest = Math.max(1, ...rows.flatMap((row) => [row.income, row.outgoing]));
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;

  return (
    <div className={styles.flowRows}>
      {rows.map((row) => {
        const left = round2(row.income - row.outgoing);
        return (
          <section key={row.key} className={styles.flowRow} aria-label={row.name}>
            <div className={styles.flowRowHead}>
              <span className={styles.flowRowName}>{row.name}</span>
              <span className={styles.flowRowSpan}>
                <RollingFigure>{formatCurrency(row.from)}</RollingFigure> → <strong style={{ color: row.to < 0 ? "var(--color-expense-text)" : undefined }}><RollingFigure>{formatCurrency(row.to)}</RollingFigure></strong>
              </span>
            </div>
            {/* Two boxes of the same width whatever the digits; the figures shrink to fit rather than spill out. */}
            <div className={styles.flowAmounts}>
              <span className={`${styles.flowAmount} ${styles.flowAmountIn}`}>
                <span><RollingFigure>{signed(row.income)}</RollingFigure></span>
              </span>
              <span className={`${styles.flowAmount} ${styles.flowAmountOut}`}>
                <span><RollingFigure>{signed(-row.outgoing)}</RollingFigure></span>
              </span>
            </div>
            <div className={styles.flowRowBars}>
              <span>{t("planner.rowsIn")}</span>
              <span className={styles.flowRowTrack}>
                <span ref={across} className={styles.flowRowIn} style={{ width: `${(row.income / longest) * 100}%` }} />
              </span>
              <span className={styles.flowRowIncome}><RollingFigure>{signed(row.income)}</RollingFigure></span>

              <span>{t("planner.rowsOut")}</span>
              <span className={styles.flowRowTrack}>
                <span ref={across} className={styles.flowRowOut} style={{ width: `${(row.outgoing / longest) * 100}%` }} />
              </span>
              <span className={styles.flowRowExpense}><RollingFigure>{signed(-row.outgoing)}</RollingFigure></span>
            </div>
            <p className={styles.flowRowLeft}>
              {left >= 0 ? t(row.quarter ? "planner.rowsLeftQuarter" : "planner.rowsLeft") : t(row.quarter ? "planner.rowsShortQuarter" : "planner.rowsShort")}{" "}
              <span className={left >= 0 ? styles.flowRowIncome : styles.flowRowExpense}><RollingFigure>{signed(left)}</RollingFigure></span>
            </p>
          </section>
        );
      })}
    </div>
  );
}

export default PlanMonthRows;
