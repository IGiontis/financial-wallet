import { useMemo } from "react";
import { Badge } from "reactstrap";
import { useTranslation } from "react-i18next";
import { SegmentedBar } from "../../../shared/components/SegmentedBar";
import { FiChevronRight } from "react-icons/fi";
import { periodTotals, type MonthForecast } from "../billsUtils";
import { dateFormat, formatMonthName } from "../../../shared/utils/dates";
import styles from "../css/BillsPage.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

export function PeriodSummary({ breakdown, formatCurrency, onOpenBreakdown }: { breakdown: MonthForecast; formatCurrency: (n: number) => string; onOpenBreakdown: () => void }) {
  const { t, i18n } = useTranslation();
  const totals = useMemo(() => periodTotals(breakdown), [breakdown]);

  // The calendar month is the frame people think in, even for odd intervals.
  const periodEnd = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0);
  }, []);
  const endLabel = dateFormat("dayShort", i18n.resolvedLanguage ?? "en").format(periodEnd);

  const settled = totals.due <= 0 && totals.totalCount > 0;
  const paidLine = t("bills.nOfMPaidLeft", { paid: totals.totalCount - totals.unpaidCount, total: totals.totalCount, left: formatCurrency(totals.due) });

  return (
    <div
      className={`${styles.periodCard} ${styles.forecastCardTappable} p-3 p-lg-4 mb-3`}
      role="button"
      tabIndex={0}
      onClick={onOpenBreakdown}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenBreakdown();
        }
      }}
      title={t("bills.seeBreakdown")}
    >
      <div className="stat-head d-flex justify-content-between align-items-center gap-2">
        <span>
          {settled ? t("bills.allSettled") : t("bills.toPayThisPeriod")}
        </span>
        <Badge color="secondary" pill style={{ fontSize: "var(--fs-caption)", fontWeight: 500 }}>
          {t("bills.periodEnds", { date: endLabel })}
        </Badge>
      </div>

      <div className="d-flex align-items-baseline flex-wrap gap-2 mb-1">
        <span className={`${styles.bigAmount} ${settled ? styles.bigAmountSettled : ""}`}><RollingFigure>{formatCurrency(settled ? totals.paid : totals.due)}</RollingFigure></span>
        {!settled && totals.total > 0 && (
          <span className="text-body-secondary" style={{ fontSize: "var(--fs-text)" }}>
            {t("bills.ofTotal", { total: formatCurrency(totals.total) })}
          </span>
        )}
      </div>

      {totals.totalCount === 0 ? (
        <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-small)" }}>
          {t("bills.noBillsHint")}
        </p>
      ) : (
        <>
          <p className="text-body-secondary mb-2" style={{ fontSize: "var(--fs-small)" }}>
            {settled ? t("bills.allSettledHint") : t("bills.alreadyPaid", { amount: formatCurrency(totals.paid) })}
          </p>

          {/* A piece per bill of the month, as wide as its amount: the paid ones
              filled, the rest outlined — which weigh most, and which are open. */}
          <SegmentedBar
            segments={breakdown.items.map((item) => ({ id: `${item.bill.id}|${item.periodKey}|${item.installmentIndex ?? 0}`, label: item.bill.name, amount: item.amount, done: item.isPaid }))}
            label={paidLine}
            describe={(segment) => t(segment.done ? "bills.segPaid" : "bills.segOpen", { name: segment.label, amount: formatCurrency(segment.amount) })}
          />

          <div className="mt-2 text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
            {paidLine}
          </div>

          <div className={styles.forecastHint}>
            {t("bills.seeBreakdown")}
            <FiChevronRight size={13} style={{ verticalAlign: "-2px" }} aria-hidden />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * What next month will cost, in two halves kept apart: the bills whose amount is known (a fact) and those that have to be
 * estimated (a forecast). A single total would present both with the same false confidence.
 */
export function NextMonthCard({ forecast, formatCurrency, onOpenBreakdown }: { forecast: MonthForecast; formatCurrency: (n: number) => string; onOpenBreakdown: () => void }) {
  const { t, i18n } = useTranslation();

  // The month named on its own — "Μάρτιος", not the genitive "Μαρτίου".
  const monthLabel = formatMonthName(forecast.monthStart, i18n.resolvedLanguage ?? "en");

  return (
    <div
      className={`${styles.forecastCard} ${styles.forecastCardTappable} p-3 p-lg-4 mb-3`}
      role="button"
      tabIndex={0}
      onClick={onOpenBreakdown}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenBreakdown();
        }
      }}
      title={t("bills.seeBreakdown")}
    >
      <div className="stat-head d-flex justify-content-between align-items-center gap-2">
        <span>{t("bills.nextMonthTitle")}</span>
        <Badge color="secondary" pill style={{ fontSize: "var(--fs-caption)", fontWeight: 500 }}>
          {monthLabel}
        </Badge>
      </div>

      <div className={styles.forecastLine}>
        <span className={styles.forecastLabel}>
          {t("bills.fixedTotal")}
          <span className={styles.forecastCount}>{t("bills.billCount", { count: forecast.fixedCount })}</span>
        </span>
        <span className={styles.forecastValue}><RollingFigure>{formatCurrency(forecast.fixed)}</RollingFigure></span>
      </div>

      <div className={styles.forecastLine}>
        <span className={styles.forecastLabel}>
          <span className={styles.forecastOp} aria-hidden>
            +
          </span>
          {t("bills.variableTotal")}
          <span className={styles.forecastCount}>{t("bills.billCount", { count: forecast.variableCount })}</span>
        </span>
        <span className={styles.forecastValue}><RollingFigure>{formatCurrency(forecast.variable)}</RollingFigure></span>
      </div>

      <div className={`${styles.forecastLine} ${styles.forecastTotalLine}`}>
        <span className={styles.forecastLabel}>{t("bills.approxTotal")}</span>
        <span className={styles.forecastTotal}>≈ <RollingFigure>{formatCurrency(forecast.total)}</RollingFigure></span>
      </div>

      {/* Prepaying is what makes this figure move — say what came off it, or
          next month simply looks unaccountably cheap. */}
      {forecast.prepaid > 0 && <div className={styles.forecastNote}>⏩ {t("bills.prepaidNote", { amount: formatCurrency(forecast.prepaid), count: forecast.prepaidCount })}</div>}

      <div className={styles.forecastHint}>
        {t("bills.seeBreakdown")}
        <FiChevronRight size={13} style={{ verticalAlign: "-2px" }} aria-hidden />
      </div>
    </div>
  );
}
