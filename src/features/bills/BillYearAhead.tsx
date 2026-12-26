import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { MonthAhead } from "./billsUtils";
import { monthExtremes } from "../../shared/utils/monthExtremes";
import { formatMonthName } from "../../shared/utils/dates";
import { MonthBars } from "../../shared/components/MonthBars";
import styles from "./css/BillsPage.module.css";
import { round2 } from "../../shared/utils/rounding";
import { RollingFigure } from "../../shared/motion/RollingFigure";

/**
 * The twelve months ahead, each as long as it is expensive. One markup, two layouts: full-width rows on a phone, columns
 * from `sm` up. The bar's length comes from a custom property, so only its axis differs.
 */
export default function BillYearAhead({
  months,
  formatCurrency,
  locale,
  onOpenMonth,
}: {
  months: MonthAhead[];
  formatCurrency: (n: number) => string;
  locale: string;
  /** Opens that month's own breakdown — the list behind the bar. */
  onOpenMonth: (offset: number) => void;
}) {
  const { t } = useTranslation();

  // Named the way a sentence names a month, not the way a date does.
  const longName = useMemo(() => (date: Date) => formatMonthName(date, locale), [locale]);

  const total = months.reduce((sum, month) => sum + month.total, 0);
  // The dear months and the easy ones, every tied month at each end, only where they stand a quarter off the average: on a
  // flat year every month is the heaviest, and saying so is noise.
  const { highs: notable, lows: easy } = monthExtremes(months, 0.25);
  const names = (list: MonthAhead[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(list.map((m) => longName(m.start)));

  return (
    <div className={styles.yearAhead}>
      <div className="stat-head d-flex justify-content-between align-items-baseline gap-2">
        <span>{t("bills.yearAheadTitle")}</span>
        <span className={styles.yearAheadTotal}><RollingFigure>{formatCurrency(total)}</RollingFigure></span>
      </div>
      <div className={styles.yearAheadHint}>{t("bills.yearAheadHint")}</div>

      {/* The bars are shared with «Έσοδα»; the dear month red, the easy one green. */}
      <MonthBars
        months={months.map((month) => {
          const left = round2(month.total - month.paid);
          return {
            ...month,
            title:
              month.paid > 0
                ? `${longName(month.start)} — ${formatCurrency(month.total)} · ${t("bills.yearAheadPaidTitle", { paid: formatCurrency(month.paid), left: formatCurrency(left) })}`
                : `${longName(month.start)} — ${formatCurrency(month.total)}`,
          };
        })}
        formatCurrency={formatCurrency}
        locale={locale}
        label={t("bills.yearAheadTitle")}
        highs={notable}
        lows={easy}
        highTone="expense"
        lowTone="income"
        onOpen={onOpenMonth}
        paidLegend={t("bills.yearAheadPrepaid")}
      />

      {(notable.length > 0 || easy.length > 0) && (
        <p className={styles.yearAheadNote}>
          {notable.length === 1 && t("bills.yearAheadPeak", { month: longName(notable[0].start), amount: formatCurrency(notable[0].total), count: notable[0].count })}
          {notable.length > 1 && t("bills.yearAheadPeakMany", { months: names(notable), amount: formatCurrency(notable[0].total) })}
          {notable.length > 0 && easy.length > 0 && " "}
          {easy.length === 1 && t("bills.yearAheadLow", { month: longName(easy[0].start), amount: formatCurrency(easy[0].total) })}
          {easy.length > 1 && t("bills.yearAheadLowMany", { months: names(easy), amount: formatCurrency(easy[0].total) })}
        </p>
      )}
    </div>
  );
}
