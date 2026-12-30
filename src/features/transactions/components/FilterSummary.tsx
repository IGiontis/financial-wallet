import { useMemo } from "react";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { useTranslation } from "react-i18next";
import styles from "../pages/css/TransactionPage.module.css";
import { computeFilterTotals } from "../filterTotals";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

// The totals of whatever filter is applied, by `filterTotals.ts` — the rule the calendar tab shares.

export function FilterSummary({ transactions, formatCurrency }: { transactions: Transaction[]; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const { earned, spent, fromGoals, net, count } = useMemo(() => computeFilterTotals(transactions), [transactions]);

  if (count === 0) return null;

  return (
    <div className={styles.summaryBar}>
      {spent > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.totalSpent")}</span>
          <span className={styles.summaryValue} style={{ color: "var(--color-expense)" }}>
            <RollingFigure>{formatCurrency(spent)}</RollingFigure>
          </span>
        </span>
      )}

      {fromGoals > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.goalsPaid")}</span>
          <span className={styles.summaryValue} style={{ color: "var(--color-goal)" }}>
            <RollingFigure>{formatCurrency(fromGoals)}</RollingFigure>
          </span>
        </span>
      )}

      {earned > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.totalEarned")}</span>
          <span className={styles.summaryValue} style={{ color: "var(--color-income)" }}>
            <RollingFigure>{formatCurrency(earned)}</RollingFigure>
          </span>
        </span>
      )}

      {/* Net only adds information when both sides are present */}
      {spent > 0 && earned > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.net")}</span>
          <span className={styles.summaryValue} style={{ color: net >= 0 ? "var(--color-income)" : "var(--color-expense)" }}>
            {net >= 0 ? "+" : ""}
            <RollingFigure>{formatCurrency(net)}</RollingFigure>
          </span>
        </span>
      )}

      <span className={styles.summaryCount}>{t("transactions.transactionCount", { count })}</span>
    </div>
  );
}
