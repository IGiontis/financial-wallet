import { useTranslation } from "react-i18next";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { goalSpent } from "../goalEnd";
import { collected } from "../goalHolding";
import { spentCount } from "./useGoalEnd";
import styles from "./css/GoalEnd.module.css";

const VERDICT = { less: "goalEnd.accLess", exact: "goalEnd.accExact", more: "goalEnd.accMore" };

/** The account of a goal spent bit by bit: collected, spent, and whether that was less, exactly as much, or more. */
export function GoalAccount({ goal, transactions }: { goal: InvestmentGoalWithStats; transactions: Transaction[] }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const own = goalSpent(goal, transactions);
  // What someone else paid was spent the day they paid.
  const spent = round2(own + (goal.totalCovered ?? 0));
  const saved = collected(goal);
  const more = round2(spent - saved);
  const byCard = round2(own - (goal.spentSoFar ?? 0));
  const verdict = Math.abs(more) < 0.005 ? "exact" : more < 0 ? "less" : "more";
  return (
    <>
      <dl className={styles.account}>
        <div>
          <dt>{t("goalEnd.accSaved")}</dt>
          <dd>{format(saved)}</dd>
        </div>
        <div>
          <dt>{t("goalEnd.accSpent", { count: spentCount(goal, transactions) })}</dt>
          <dd>{format(spent)}</dd>
        </div>
        <div className={styles.verdict} data-verdict={verdict}>
          <dt>{t(VERDICT[verdict])}</dt>
          {verdict !== "exact" && <dd>{format(Math.abs(more))}</dd>}
        </div>
      </dl>
      {byCard > 0.005 && <p className={styles.note}>{t("goalEnd.accByCard", { amount: format(byCard) })}</p>}
    </>
  );
}
