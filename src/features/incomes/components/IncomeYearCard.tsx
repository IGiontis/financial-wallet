import { useTranslation } from "react-i18next";
import type { IncomeYear } from "../incomesUtils";
import { useIncomeIcon } from "./incomeIconContext";
import type { IncomeFormats } from "../incomeText";
import styles from "../css/IncomesPage.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/**
 * The twelve months from this one. The sum is written out under the figure (1.450×12 + … + 320×10), which explains why "a
 * month across the year" comes out under this month's total. To read, not to press: incomes are opened from the list.
 */
export function IncomeYearCard({ year, formatCurrency, f }: { year: IncomeYear; formatCurrency: (n: number) => string; f: IncomeFormats }) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const iconOf = useIncomeIcon();
  const rows = year.rows.filter((r) => r.count > 0);
  const approx = year.approximate ? "≈" : "";
  const top = rows[0]?.total ?? 0;

  return (
    <section className={`${styles.yearCard} p-3 p-lg-4`} aria-labelledby="incomes-year-title">
      <div id="incomes-year-title" className="stat-head mb-1">
        {t("incomes.year.title")}
      </div>
      <div className={styles.yearMuted}>{t("incomes.year.range", { from: f.monthYearShort.format(year.from), to: f.monthYearShort.format(year.to) })}</div>

      {rows.length === 0 ? (
        <p className={`${styles.yearMuted} mb-0 mt-3`}>
          {t("incomes.year.empty")}
        </p>
      ) : (
        <>
          <div className="d-flex align-items-baseline justify-content-between gap-2 mt-3">
            <span className={styles.yearMuted}>{t("incomes.year.total")}</span>
            <span className={styles.yearAmount}>
              {approx}
              <RollingFigure>{formatCurrency(year.total)}</RollingFigure>
            </span>
          </div>
          <div className="d-flex align-items-baseline justify-content-between gap-2 mt-1">
            <span className={styles.yearMuted}>{t("incomes.year.perMonth")}</span>
            <span className="fw-semibold tabular-nums">
              {approx}
              <RollingFigure>{formatCurrency(year.perMonth)}</RollingFigure>
            </span>
          </div>

          <hr className={styles.yearDivider} />

          <div className="d-flex flex-column gap-2">
            {rows.map((row) => (
              <div key={row.income.id}>
                <div className="d-flex justify-content-between align-items-baseline gap-2 mb-1" style={{ fontSize: "var(--fs-text)" }}>
                  <span className="text-break" style={{ minWidth: 0 }}>
                    <span aria-hidden>{iconOf(row.income)}</span> {row.income.name}
                  </span>
                  <span className="flex-shrink-0 tabular-nums">
                    {row.approximate ? "≈" : ""}
                    <RollingFigure>{formatCurrency(row.total)}</RollingFigure>
                  </span>
                </div>
                <div className={styles.yearTrack}>
                  <div ref={across} className={styles.yearFill} style={{ width: `${top > 0 ? (row.total / top) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>

          <hr className={styles.yearDivider} />

          <div className={styles.yearNote}>
            {rows.map((r) => `${formatCurrency(r.each)}×${r.count}`).join(" + ")} = {approx}
            {formatCurrency(year.total)}
          </div>
        </>
      )}
    </section>
  );
}
