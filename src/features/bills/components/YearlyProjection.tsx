import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { BillWithStatus, Category } from "../../../shared/types/IndexTypes";
import { totalsAreApproximate, yearlyBreakdown } from "../billsUtils";
import { categoryLabel } from "../../../shared/utils/categories";
import styles from "../css/BillsPage.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

export function YearlyProjection({
  bills,
  categoryFor,
  formatCurrency,
  onOpenCategory,
}: {
  bills: BillWithStatus[];
  categoryFor: (id: string) => Category | undefined;
  formatCurrency: (n: number) => string;
  onOpenCategory: (categoryId: string, label: string) => void;
}) {
  const across = useGrow("across");
  const { t } = useTranslation();

  const { total, categories } = useMemo(
    () => yearlyBreakdown(bills, (id) => categoryLabel(categoryFor(id)?.name, t) || "—"),
    [bills, categoryFor, t],
  );
  const approximate = useMemo(() => totalsAreApproximate(bills.filter((b) => b.isActive)), [bills]);

  return (
    <div className={`${styles.yearlyCard} p-3 p-lg-4`}>
      <div className="mb-3">
        <div className="stat-head">{t("bills.yearlyProjection")}</div>
        <div className={styles.yearlyMuted}>{t("bills.yearlyProjectionHint")}</div>
      </div>

      {categories.length === 0 ? (
        <p className={`${styles.yearlyMuted} mb-0`}>{t("bills.noBillsToProject")}</p>
      ) : (
        <>
          {/* Yearly headline, with the monthly equivalent below it — the two
              figures people actually budget against. */}
          <div className="d-flex align-items-baseline justify-content-between gap-2">
            <span className={styles.yearlyMuted}>{t("bills.perYear")}</span>
            <span className={styles.yearlyAmount} title={approximate.yearly ? t("bills.approximate") : undefined}>
              {approximate.yearly ? "~" : ""}
              <RollingFigure>{formatCurrency(total)}</RollingFigure>
            </span>
          </div>

          <hr className={styles.yearlyDivider} />

          <div className="d-flex align-items-baseline justify-content-between gap-2 mb-3">
            <span className={styles.yearlyMuted}>{t("bills.monthlyEquivalentLabel")}</span>
            <span className={`${styles.yearlyMonthly} fw-semibold`} title={approximate.monthly ? t("bills.approximate") : undefined}>
              {/* The year ÷ 12, months off included: an average, and it says so. */}
              {t("bills.avgPerMonth", { amount: `${approximate.monthly ? "~" : ""}${formatCurrency(total / 12)}` })}
            </span>
          </div>

          <hr className={styles.yearlyDivider} />

          <div className={`${styles.yearlyKicker} text-uppercase mb-2`}>{t("bills.byCategory")}</div>
          <div className={`${styles.yearlyHint} mb-2`}>{t("bills.tapCategoryHint")}</div>

          <div className="d-flex flex-column gap-2">
            {categories.map((c) => (
              <button key={c.categoryId} type="button" className={styles.yearlyCategory} onClick={() => onOpenCategory(c.categoryId, c.label)}>
                <div className="d-flex justify-content-between align-items-baseline gap-2 mb-1" style={{ fontSize: "var(--fs-small)" }}>
                  <span className="text-break d-flex align-items-center gap-1" style={{ minWidth: 0 }}>
                    <span aria-hidden>{categoryFor(c.categoryId)?.icon ?? "•"}</span>
                    {c.label}
                  </span>
                  <span className="flex-shrink-0 text-end tabular-nums">
                    <RollingFigure>{formatCurrency(c.yearlyAmount)}</RollingFigure> <span className="fw-semibold">{Math.round(c.percentage)}%</span>
                    <span className="d-block" style={{ fontSize: "var(--fs-caption)" }}>
                      {t("bills.avgPerMonth", { amount: formatCurrency(c.yearlyAmount / 12) })}
                    </span>
                  </span>
                </div>
                <div className={styles.yearlyTrack}>
                  <div ref={across} className={styles.yearlyFill} style={{ width: `${c.percentage}%` }} />
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
