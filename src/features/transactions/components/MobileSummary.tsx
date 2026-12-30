import { useMemo } from "react";
import { FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { MoneyTile, MoneyTiles } from "../../../shared/components/MoneyTile";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { useTranslation } from "react-i18next";
import styles from "../pages/css/TransactionPage.module.css";
import { computeFilterTotals } from "../filterTotals";

/** What the filter holds, at the top of the phone's page: out and in, then the net and how many. */
export function MobileSummary({ transactions, formatCurrency }: { transactions: Transaction[]; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const { earned, spent, fromGoals, net, count } = useMemo(() => computeFilterTotals(transactions), [transactions]);
  return (
    <div className="mb-3" data-tour="transactions-list">
      <MoneyTiles across={2}>
        <MoneyTile label={t("transactions.totalSpent")} value={formatCurrency(spent)} sub={fromGoals > 0 ? t("transactions.goalsPaidOf", { amount: formatCurrency(fromGoals) }) : undefined} tone="expense" icon={FiTrendingDown} />
        <MoneyTile label={t("transactions.totalEarned")} value={formatCurrency(earned)} tone="income" icon={FiTrendingUp} />
      </MoneyTiles>
      <div className={styles.sumLine}>
        <span>
          {t("transactions.net")}{" "}
          <b style={{ color: net > 0 ? "var(--color-income-text)" : net < 0 ? "var(--color-expense-text)" : undefined }}>
            {net > 0 ? "+" : net < 0 ? "−" : ""}
            {formatCurrency(Math.abs(net))}
          </b>
        </span>
        <span>{t("transactions.transactionCount", { count })}</span>
      </div>
    </div>
  );
}
