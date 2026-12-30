import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { PlanPeriod } from "../plannerUtils";
import type { MoneySoFar } from "../planMonthView";
import SoFar from "./SoFar";
import styles from "../css/PlannerPage.module.css";
import { amountWith, signedWith } from "../../../shared/charts/chartTheme";
import { dateFormat } from "../../../shared/utils/dates";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

interface PlanMonthRowsProps {
  /** The first is the month — or quarter — under way, counted from today. */
  periods: PlanPeriod[];
  /** What the records brought and took from a day to today; absent when the plan starts from a figure of your own. */
  soFarSince?: (from: Date) => MoneySoFar | undefined;
  formatCurrency: (n: number) => string;
  locale: string;
}

/** One month to a row: what is left at its end, and what comes in and goes out as two bars on one shared length. */
export function PlanMonthRows({ periods, soFarSince, formatCurrency, locale }: PlanMonthRowsProps) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const monthFmt = useMemo(() => dateFormat("monthYear", locale), [locale]);
  const shortFmt = useMemo(() => dateFormat("monthShort", locale), [locale]);

  const isQuarter = (period: PlanPeriod) => period.key.includes("Q");
  const nameOf = (period: PlanPeriod) =>
    isQuarter(period) ? `${shortFmt.format(period.start)} — ${monthFmt.format(new Date(period.start.getFullYear(), period.start.getMonth() + 2, 1))}` : monthFmt.format(period.start);
  // One length for every bar on the page, so a month's bars can be compared with another's.
  const longest = Math.max(1, ...periods.flatMap((period) => [period.income, period.outgoing]));
  const amount = amountWith(formatCurrency);
  const signed = signedWith(formatCurrency);

  return (
    <div className={styles.flowRows}>
      <div className="stat-head">{t(periods.some(isQuarter) ? "planner.eachQuarter" : "planner.eachMonth")}</div>
      {periods.map((period, index) => {
        const underWay = index === 0;
        const soFar = underWay ? soFarSince?.(period.start) : undefined;
        return (
          <section key={period.key} className={styles.flowRow} aria-label={nameOf(period)}>
            <div className={styles.flowRowHead}>
              <span>
                <span className={styles.flowRowName}>{nameOf(period)}</span>
                {underWay && <span className={styles.flowRowAside}> {t("planner.boxFromToday")}</span>}
              </span>
              <span className={styles.flowRowAside}>
                {t("planner.monthAtEnd")}{" "}
                <strong style={{ color: period.balance < 0 ? "var(--color-expense-text)" : undefined }}>
                  <RollingFigure>{amount(period.balance)}</RollingFigure>
                </strong>
              </span>
            </div>
            <div className={styles.flowRowBars}>
              <span>{t("planner.moneyIn")}</span>
              <span className={styles.flowRowTrack}>
                <span ref={across} className={styles.flowRowIn} style={{ width: `${(period.income / longest) * 100}%` }} />
              </span>
              <span className={styles.flowRowIncome}><RollingFigure>{signed(period.income)}</RollingFigure></span>

              <span>{t("planner.moneyOut")}</span>
              <span className={styles.flowRowTrack}>
                <span ref={across} className={styles.flowRowOut} style={{ width: `${(period.outgoing / longest) * 100}%` }} />
              </span>
              <span className={styles.flowRowExpense}><RollingFigure>{signed(-period.outgoing)}</RollingFigure></span>
            </div>
            {soFar && <SoFar soFar={soFar} formatCurrency={formatCurrency} />}
          </section>
        );
      })}
    </div>
  );
}

export default PlanMonthRows;
