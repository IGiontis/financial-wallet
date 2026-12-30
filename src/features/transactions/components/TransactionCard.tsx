import type { Transaction, Category } from "../../../shared/types/IndexTypes";
import { useTranslation } from "react-i18next";
import { categoryLabel } from "../../../shared/utils/categories";
import styles from "../pages/css/TransactionPage.module.css";
import { goalPaid, isDebtTransfer, isGoalWithdrawal } from "../../../shared/utils/moneyModel";
import { resolveCategory, isMoneyIn, onlyMoved, tinted, getGoalBadgeStyle, getInvestmentBadgeStyle } from "../rowLook";

/**
 * One record as a card to tap, on the phone and inside a day of the calendar. Borrowed money reads as neither earned nor spent: no
 * sign, the body's own ink and «δανεικά» beside the name. A repayment's interest is a real cost and stays red.
 */
export function TransactionCard({ tx, categories, formatCurrency, onView, flash = "" }: { tx: Transaction; categories: Category[]; formatCurrency: (n: number) => string; /** Absent: the card only shows. */ onView?: () => void; flash?: string }) {
  const { t } = useTranslation();
  const cat = resolveCategory(tx, categories);
  const isInvestment = !!tx.isInvestmentTransaction;
  const isPositive = isMoneyIn(tx);
  const moved = onlyMoved(tx);
  // A tag only where it says more than the amount's sign and colour already
  // do: money into or out of a goal or an investment, or borrowed money.
  const kind = isDebtTransfer(tx)
    ? { label: t("transactions.loanMark"), style: tinted("--color-text-secondary") }
    : goalPaid(tx) > 0
      ? { label: t("transactions.fromGoal"), style: getGoalBadgeStyle("deposit") }
    : tx.isGoalTransaction || isInvestment
      ? { label: tx.contributionType === "withdrawal" ? t("transactions.withdrawal") : t("transactions.deposit"), style: tx.isGoalTransaction ? getGoalBadgeStyle(tx.contributionType) : getInvestmentBadgeStyle(tx.contributionType) }
      : undefined;

  const body = (
    <>
      <span className={styles.txIcon} style={{ background: moved ? "var(--color-background-secondary)" : isPositive ? "var(--income-wash)" : "var(--expense-wash)" }} aria-hidden>
        {cat?.icon ?? "💳"}
      </span>
      <span className={styles.txBody}>
        <span className={styles.txName}>{tx.description}</span>
        <span className={styles.txMeta}>
          {kind && (
            <span className={styles.txKind} style={kind.style}>
              {kind.label}
            </span>
          )}
          <span className={styles.txCat}>{categoryLabel(cat?.name, t) || "—"}</span>
        </span>
      </span>
      <span
        className={styles.txAmount}
        style={{ color: isDebtTransfer(tx) || isGoalWithdrawal(tx) ? "var(--color-text-primary)" : tx.transferId ? "var(--color-text-secondary)" : isPositive ? "var(--color-income-text)" : "var(--color-expense-text)" }}
      >
        {moved ? "" : isPositive ? "+" : "−"}
        {formatCurrency(tx.amount)}
      </span>
    </>
  );
  const className = `${styles.txCard} ${flash}`.trim();
  return onView ? (
    <button type="button" className={className} onClick={onView}>
      {body}
    </button>
  ) : (
    <div className={className} role="listitem">
      {body}
    </div>
  );
}
