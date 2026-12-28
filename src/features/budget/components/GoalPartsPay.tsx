import { useMemo } from "react";
import { FiCheck } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { useTransactions } from "../../transactions/hooks/useTransactions";
import { goalExpenses, goalSpent } from "../goalEnd";
import { ownSaved } from "../goalHolding";
import { coveredShare, goalLoans } from "../goalLoans";
import { payParts, stillToPay, type PartPaid } from "../goalParts";
import { useGoalLoans } from "../useGoalLoans";
import styles from "./css/GoalParts.module.css";

type Format = (n: number) => string;

/** Whether the money left covers what is still to be paid or, once everything is, how it came out. */
function useWhereItStands(goal: InvestmentGoalWithStats, rows: PartPaid[], spent: number, formatCurrency: Format) {
  const { t } = useTranslation();
  const left = ownSaved(goal);
  if (rows.every((row) => row.done)) {
    const over = round2(spent - (goal.spentSoFar ?? 0));
    if (left > 0.005) return t("goals.partPay.allLeft", { left: formatCurrency(left) });
    return over > 0.005 ? t("goals.partPay.allOver", { over: formatCurrency(over) }) : t("goals.partPay.allEven");
  }
  const need = stillToPay(rows);
  const missing = round2(need - left);
  return t(missing > 0.005 ? "goals.partPay.short" : "goals.partPay.enough", { left: formatCurrency(left), need: formatCurrency(need), missing: formatCurrency(missing) });
}

/**
 * A goal's parts once its money is being spent: what each was thought to cost, what was paid of it, ✓ for those paid
 * whole. `onOpen`: a part pressed, with the expenses others paid for the goal; without it the list only shows.
 */
export function GoalPartsPay({ goal, onOpen, formatCurrency }: { goal: InvestmentGoalWithStats; onOpen?: (row: PartPaid, covered: string[]) => void; formatCurrency: Format }) {
  const { t } = useTranslation();
  const { data: transactions = [] } = useTransactions({ fetch: false });
  const { debts } = useGoalLoans(goal);
  const loans = useMemo(() => goalLoans(goal, debts, transactions), [goal, debts, transactions]);
  /** The expenses someone else paid for the goal. */
  const covered = useMemo(() => loans.flatMap((loan) => loan.expenseId ?? []), [loans]);
  const parts = goal.parts ?? [];
  const own = payParts(parts, goalExpenses(goal, transactions));
  const others = payParts(parts, transactions.filter((tx) => covered.includes(tx.id)));
  const { rows } = payParts(parts, [...goalExpenses(goal, transactions), ...transactions.filter((tx) => covered.includes(tx.id))]);
  const noPart = round2((goal.totalCovered ?? 0) - others.rows.reduce((sum, row) => sum + row.paid, 0));
  // Of those for no part, what the user has given back since is their own money.
  const inParts = new Set(transactions.filter((tx) => parts.some((part) => part.id === tx.goalPartId)).map((tx) => tx.id));
  const repaid = Math.min(coveredShare(goal, debts.filter((debt) => !loans.some((loan) => loan.debtId === debt.id && !!loan.expenseId && inParts.has(loan.expenseId)))).repaid, noPart);
  const loose = [
    { key: "other", amount: own.other },
    { key: "repaid", amount: repaid },
    { key: "covered", amount: round2(noPart - repaid) },
  ].filter((line) => line.amount > 0.005);
  const stands = useWhereItStands(goal, rows, goalSpent(goal, transactions), formatCurrency);

  const verdict = ({ part, paid, done }: PartPaid) => {
    if (!done) return t(paid > 0.005 ? "goals.partPay.soFar" : "goals.partPay.notYet");
    if (paid > part.max + 0.005) return <span className={styles.over}>{t("goals.partPay.over", { amount: formatCurrency(round2(paid - part.max)) })}</span>;
    if (paid < part.min - 0.005) return <span className={styles.under}>{t("goals.partPay.under", { amount: formatCurrency(round2(part.min - paid)) })}</span>;
    return t("goals.partPay.asPlanned");
  };

  return (
    <>
      <ul className={styles.list} aria-label={t("goals.partsTitle")}>
        {rows.map((row) => {
          const { part, paid, done } = row;
          return (
            <li key={part.id} className={styles.item}>
              <div className={styles.payRow}>
                {onOpen ? (
                  <button
                    type="button"
                    className={styles.tick}
                    aria-pressed={done}
                    aria-haspopup="dialog"
                    aria-label={t("goals.partPay.tick", { name: part.label })}
                    onClick={() => onOpen(row, covered)}
                  >
                    <FiCheck aria-hidden />
                  </button>
                ) : (
                  <span className={styles.tick} data-done={done || undefined} role="img" aria-label={t(done ? "goals.partPay.tick" : "goals.partPay.notYet", { name: part.label })}>
                    <FiCheck aria-hidden />
                  </span>
                )}
                <span className={styles.payWords}>
                  <span className={styles.itemName}>{part.label}</span>
                  <span className={styles.money}>{part.min < part.max ? t("goals.partRange", { min: formatCurrency(part.min), max: formatCurrency(part.max) }) : t("goals.partFixed", { max: formatCurrency(part.max) })}</span>
                </span>
                <span className={styles.paySide}>
                  <span className={styles.money}>{paid > 0.005 ? formatCurrency(paid) : "–"}</span>
                  <span>{verdict(row)}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {loose.map(({ key, amount }) => (
        <p key={key} className={styles.payOther}>
          <span>{t(`goals.partPay.${key}`)}</span>
          <span className={styles.money}>{formatCurrency(amount)}</span>
        </p>
      ))}
      {onOpen && (
        <p className={styles.stands} role="status">
          {stands}
        </p>
      )}
    </>
  );
}
