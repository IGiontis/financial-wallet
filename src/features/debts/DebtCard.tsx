import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { FiChevronRight } from "react-icons/fi";
import { dateFormat, firestoreToDate } from "../../shared/utils/dates";
import type { DebtWithStatus } from "../../shared/types/IndexTypes";
import { DebtButtons, type DebtActions } from "./DebtInside";
import { clearedPercent, debtName, forgivenTag } from "./debtsUtils";
import { loanPath } from "./debtSides";
import styles from "./css/DebtsPage.module.css";
import { RollingFigure } from "../../shared/motion/RollingFigure";
import { useGrow } from "../../shared/motion/onArrival";

/** One of several debts with a person. Its payments and how the amount comes out are on its own page (`DebtInside`). */
export function DebtCard({ debt, formatCurrency, locale, className = "", ...actions }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string; /** The saved flash / pending mark of the record (`useSavedFlash`). */ className?: string } & DebtActions) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const dateFmt = dateFormat("day", locale);
  const borrowed = debt.direction === "owed_by_me";
  const name = debtName(debt, t);
  const closed = debt.forgiven ? firestoreToDate(debt.forgiven.date) : debt.payments[0] ? firestoreToDate(debt.payments[0].date) : undefined;
  const took = `${t(borrowed ? "debts.took" : "debts.gave")} ${formatCurrency(debt.amount)} · ${dateFmt.format(firestoreToDate(debt.date))}`;

  return (
    <article className={`${styles.debtCard} ${className}`} aria-label={name}>
      <Link to={loanPath(debt.id)} className={styles.debtOpen}>
        <span className={styles.debtHead}>
          <span className={styles.blockTitle}>
            {name} <FiChevronRight size={16} aria-hidden />
          </span>
          {debt.isSettled ? <span className={styles.settledTag}>{t(debt.forgiven ? forgivenTag(debt) : "debts.settled")}</span> : <span className={styles.debtLeft}><RollingFigure>{formatCurrency(debt.remaining)}</RollingFigure></span>}
        </span>
        {!debt.isSettled && (
          <span className={styles.receiptBar} aria-hidden>
            <span ref={across} style={{ width: `${clearedPercent(debt)}%` }} />
          </span>
        )}
        <span className={styles.debtLine}>
          {took}
          {debt.isSettled && closed ? ` · ${t("debts.closedOn", { date: dateFmt.format(closed) })}` : ""}
          {!debt.isSettled && debt.paid > 0 ? ` · ${t(borrowed ? "debts.repaidOut" : "debts.repaidIn")} ${formatCurrency(debt.paid)}` : ""}
          {!debt.isSettled && debt.dueDate ? ` · ${t("debts.receiptBy", { date: dateFmt.format(firestoreToDate(debt.dueDate)) })}` : ""}
        </span>
      </Link>
      <DebtButtons debt={debt} formatCurrency={formatCurrency} {...actions} />
    </article>
  );
}
