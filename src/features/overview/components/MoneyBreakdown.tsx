import { useTranslation } from "react-i18next";
import styles from "../pages/css/OverviewPage.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

type Money = (n: number) => string;

export interface AccountFigure {
  id: string;
  name: string;
  amount: number;
}

const cents = (n: number) => Math.round(n * 100);

/**
 * Where the money sits: each bank and the cash, less what is held for goals, adding up to the figure above to the cent.
 * Shown only when the lines do add up: the figure comes from the records and the banks from their last reading, and the
 * two can be out of step.
 */
export function MoneyBreakdown({
  accounts,
  inGoals,
  figure,
  month,
  formatCurrency,
}: {
  accounts: AccountFigure[];
  inGoals: number;
  /** The figure above, which the lines must reach. */
  figure: number;
  /** `fromGoals`: how much of the expenses goals paid. */
  month?: { label: string; income: number; expenses: number; fromGoals: number };
  formatCurrency: Money;
}) {
  const { t } = useTranslation();
  const sum = accounts.reduce((total, account) => total + cents(account.amount), 0) - cents(inGoals);
  const addsUp = accounts.length > 0 && sum === cents(figure);

  if (!addsUp && !month) return null;
  return (
    <div className={styles.breakdown}>
      {addsUp && (
        <dl className={styles.breakdownList} aria-label={t("overview.heroWhere")}>
          {accounts.map((account) => (
            <div key={account.id} className={styles.breakdownRow}>
              <dt>{account.name}</dt>
              <dd><RollingFigure>{formatCurrency(account.amount)}</RollingFigure></dd>
            </div>
          ))}
          {inGoals > 0 && (
            <div className={`${styles.breakdownRow} ${styles.breakdownQuiet}`}>
              <dt>{t("overview.heroLessGoals")}</dt>
              <dd>−<RollingFigure>{formatCurrency(inGoals)}</RollingFigure></dd>
            </div>
          )}
        </dl>
      )}
      {month && (
        <div className={`${styles.breakdownRow} ${styles.breakdownMonth}`}>
          <span>{month.label}</span>
          <span>
            <span className={styles.monthIn}>
              <span className="visually-hidden">{t("overview.heroMonthIn")} </span>+<RollingFigure>{formatCurrency(month.income)}</RollingFigure>
            </span>
            <span aria-hidden> / </span>
            <span className={styles.monthOut}>
              <span className="visually-hidden">, {t("overview.heroMonthOut")} </span>−<RollingFigure>{formatCurrency(month.expenses)}</RollingFigure>
            </span>
          </span>
        </div>
      )}
      {month && month.fromGoals > 0 && <div className="small text-body-secondary text-end">{t("transactions.goalsPaidOf", { amount: formatCurrency(month.fromGoals) })}</div>}
    </div>
  );
}

export default MoneyBreakdown;
