import { useTranslation } from "react-i18next";
import { parseISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { useTransactions } from "../../transactions/hooks/useTransactions";
import { spentNow } from "../goalEnd";
import { ownSaved } from "../goalHolding";
import { isSavingsGoal } from "../goalKinds";
import { formatDate, goalHeadline } from "./goalDisplay";

/** Whether the goal can be asked what became of its money: a savings goal with some of the user's own in it. */
export const hasMoneyToEnd = (goal: InvestmentGoalWithStats) => !goal.ended && isSavingsGoal(goal) && ownSaved(goal) > 0.005;

/** What an ended goal says about itself — its chip, its account, its closing day — the same on its card, its row and its sheet. */
export function useGoalEnd(goal: InvestmentGoalWithStats, formatCurrency: (n: number) => string) {
  const { t } = useTranslation();
  // Only what a page has loaded already: until then, the figure kept with the goal.
  const { data: transactions } = useTransactions({ fetch: false });
  const { ended } = goal;
  if (!ended) return undefined;
  const back = ended.how === "back";
  // What someone else paid was spent the day they paid: in the account, as it is in what was put in.
  const spent = round2(spentNow(ended, transactions) + (goal.totalCovered ?? 0));
  const saved = formatCurrency(goalHeadline(goal).saved);
  return {
    back,
    spent,
    chip: back ? `↩ ${t("goalEnd.notDone")}` : `✓ ${t("goalEnd.done")}`,
    account: back ? t("goalEnd.accountBack", { saved, back: formatCurrency(ended.saved) }) : t("goalEnd.account", { saved, spent: formatCurrency(spent) }),
    closedOn: t("goalEnd.closedOn", { date: formatDate(parseISODay(ended.on) ?? undefined) }),
  };
}
