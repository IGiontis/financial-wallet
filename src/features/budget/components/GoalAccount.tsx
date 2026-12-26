import { useTranslation } from "react-i18next";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { goalSpent } from "../goalEnd";
import { collected, ownSaved } from "../goalHolding";
import { coveredShare, linkedDebtIds } from "../goalLoans";
import { useGoalLoans } from "../useGoalLoans";
import { spentCount } from "./useGoalEnd";
import styles from "./css/GoalEnd.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

const VERDICT = { less: "goalEnd.accLess", exact: "goalEnd.accExact", more: "goalEnd.accMore" };

/**
 * All that a goal has gathered, line by line: what the user put in, what they gave for a loan of it, what others paid; then
 * what is still there. `over`: it was spent bit by bit and is ending, so also whether that was less, exactly as much, or more.
 */
export function GoalAccount({ goal, transactions, over = false }: { goal: InvestmentGoalWithStats; transactions: Transaction[]; over?: boolean }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const { debts, loading } = useGoalLoans(goal);
  // Until its debts are here nobody is named: the loan may be paid back.
  const unknown = loading && linkedDebtIds(goal).some((id) => !debts.some((d) => d.id === id));
  const { repaid, others } = unknown ? { repaid: 0, others: [] } : coveredShare(goal, debts);
  const own = goalSpent(goal, transactions);
  // What someone else paid was spent the day they paid.
  const spent = round2(own + (goal.totalCovered ?? 0));
  const all = collected(goal);
  const more = round2(spent - all);
  const byCard = round2(own - (goal.spentSoFar ?? 0));
  const verdict = Math.abs(more) < 0.005 ? "exact" : more < 0 ? "less" : "more";
  const left = ownSaved(goal);

  return (
    <>
      <div className={`${styles.goal} ${styles.whole}`}>
        <strong>
          <span aria-hidden>{goal.icon ?? "🎯"}</span> {goal.name}
        </strong>
        <dl className={styles.account}>
          <div>
            <dt>{t("goalEnd.accSaved")}</dt>
            <dd><RollingFigure>{format(round2(all - (goal.totalCovered ?? 0)))}</RollingFigure></dd>
          </div>
          {repaid > 0.005 && (
            <div>
              <dt>{t(others.length > 0 ? "goalEnd.accRepaidSome" : "goalEnd.accRepaid")}</dt>
              <dd><RollingFigure>{format(repaid)}</RollingFigure></dd>
            </div>
          )}
          {unknown && (
            <div>
              <dt>{t("goalEnd.accOthers")}</dt>
              <dd><RollingFigure>{format(goal.totalCovered ?? 0)}</RollingFigure></dd>
            </div>
          )}
          {others.map(({ person, amount }) => (
            <div key={person}>
              <dt>{t("goalEnd.accOther", { who: person })}</dt>
              <dd><RollingFigure>{format(amount)}</RollingFigure></dd>
            </div>
          ))}
          {!!goal.totalCovered && (
            <div className={styles.verdict}>
              <dt>{t("common.total")}</dt>
              <dd><RollingFigure>{format(all)}</RollingFigure></dd>
            </div>
          )}
          {own > 0.005 && (
            <div>
              <dt>{t("goalEnd.accSpent", { count: spentCount(goal, transactions) })}</dt>
              <dd><RollingFigure>{format(spent)}</RollingFigure></dd>
            </div>
          )}
          {over && (
            <div className={styles.verdict} data-verdict={verdict}>
              <dt>{t(VERDICT[verdict])}</dt>
              {verdict !== "exact" && <dd><RollingFigure>{format(Math.abs(more))}</RollingFigure></dd>}
            </div>
          )}
          {left > 0.005 && (
            <div className={styles.left}>
              <dt>{t("goalEnd.accLeft")}</dt>
              <dd><RollingFigure>{format(left)}</RollingFigure></dd>
            </div>
          )}
        </dl>
      </div>
      {byCard > 0.005 && <p className={styles.note}>{t("goalEnd.accByCard", { amount: format(byCard) })}</p>}
    </>
  );
}
