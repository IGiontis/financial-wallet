import { Fragment, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { BillWithStatus, Category } from "../../shared/types/IndexTypes";
import { expectedAmount, getFrequencyLabel, getIntervalCount } from "./billsUtils";
import { yearCostRanking } from "./yearCost";
import styles from "./css/BillsPage.module.css";
import { RollingFigure } from "../../shared/motion/RollingFigure";
import { useGrow } from "../../shared/motion/onArrival";

/**
 * Every running bill ranked by what it costs over the next twelve months, dearest first, each with its share of the year,
 * and a line where the dearest few reach half of it. See `yearCostRanking`.
 */
export default function BillYearCost({
  bills,
  categoryFor,
  formatCurrency,
  onOpenBill,
}: {
  bills: BillWithStatus[];
  categoryFor: (id: string) => Category | undefined;
  formatCurrency: (n: number) => string;
  onOpenBill: (bill: BillWithStatus) => void;
}) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const { total, rows } = useMemo(() => yearCostRanking(bills), [bills]);
  const top = rows[0]?.yearly ?? 0;
  // The row where the running share first reaches half — the line goes under it.
  const half = rows.findIndex((row) => row.cumulative >= 50);

  return (
    <div className={styles.yearAhead}>
      <div className="stat-head d-flex justify-content-between align-items-baseline gap-2">
        <span>{t("bills.yearCostTitle")}</span>
        <span className={styles.yearAheadTotal}><RollingFigure>{formatCurrency(total)}</RollingFigure></span>
      </div>
      <div className={styles.yearAheadHint}>{t("bills.yearCostHint")}</div>

      {rows.length === 0 ? (
        <p className="mb-0 text-body-secondary" style={{ fontSize: "var(--fs-text)" }}>
          {t("bills.noBillsToProject")}
        </p>
      ) : (
        <ol className={styles.costList}>
          {rows.map((row, index) => {
            const freq = getFrequencyLabel(row.bill);
            return (
              <Fragment key={row.bill.id}>
                <li>
                  <button type="button" className={`${styles.costRow} ${row.yearly === 0 ? styles.costRowNone : ""}`} onClick={() => onOpenBill(row.bill)}>
                    <span className={styles.costRank} aria-hidden>
                      {index + 1}
                    </span>
                    <span className={styles.costMain}>
                      <span className={styles.costName}>
                        <span aria-hidden>{categoryFor(row.bill.categoryId)?.icon ?? "🧾"}</span> {row.bill.name}
                      </span>
                      <span className={styles.costSub}>
                        {t(freq.key, { count: freq.count })}
                        {/* The year spread over its twelve months, months off included. Not the card's «αναλογία» (one charge ÷ the months it
                           covers): 60 € every two months is 30 € there, 22,50 € here with three months paused. Shown only where it differs from
                           what leaves each month. */}
                        {!(row.bill.frequency === "monthly" && getIntervalCount(row.bill) === 1 && Math.abs(row.yearly / 12 - expectedAmount(row.bill)) < 0.005) &&
                          ` · ${t("bills.yearShare", { amount: formatCurrency(row.yearly / 12) })}`}
                      </span>
                      <span className={styles.costTrack} aria-hidden>
                        <span ref={across} className={styles.costFill} style={{ width: `${top > 0 ? (row.yearly / top) * 100 : 0}%` }} />
                      </span>
                    </span>
                    <span className={styles.costFigure}>
                      <strong><RollingFigure>{formatCurrency(row.yearly)}</RollingFigure></strong>
                      <span className={styles.costShare}>{row.yearly === 0 ? t("bills.yearCostNone") : `${Math.round(row.share)}%`}</span>
                    </span>
                  </button>
                </li>
                {index === half && half < rows.length - 1 && (
                  <li className={styles.costHalf}>
                    {t("bills.yearCostHalf", { count: half + 1, pct: Math.round(row.cumulative) })}
                  </li>
                )}
              </Fragment>
            );
          })}
        </ol>
      )}
    </div>
  );
}
