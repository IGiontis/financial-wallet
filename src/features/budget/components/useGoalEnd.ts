import { useTranslation } from "react-i18next";
import { parseISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import type { GoalEndTo, InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { useTransactions } from "../../transactions/hooks/useTransactions";
import { PUT_ASIDE, PUT_ASIDE_ICON } from "../goalCategory";
import { goalExpenses, goalSpent } from "../goalEnd";
import { ownSaved } from "../goalHolding";
import { isRecurringGoal, isSavingsGoal } from "../goalKinds";
import { formatDate, goalHeadline } from "./goalDisplay";

/** Whether the goal can be asked what became of its money: a savings goal with some of the user's own in it, or already spent from. */
export const hasMoneyToEnd = (goal: InvestmentGoalWithStats) => !goal.ended && isSavingsGoal(goal) && (ownSaved(goal) > 0.005 || (goal.spentSoFar ?? 0) > 0);

/** Money kept for a time of need: it is never «done», and what is taken from it is put back. */
export const isCushion = (goal: InvestmentGoalWithStats) => !goal.ended && isSavingsGoal(goal) && goal.categoryId === PUT_ASIDE;

/** Whether something can be paid from the goal («+ Έξοδο», the ✓ of its parts): from its first money on, not only once it is full. */
export const canSpendFrom = (goal: InvestmentGoalWithStats) => (goal.isActive || goal.isCompleted) && hasMoneyToEnd(goal) && !isCushion(goal);

/** Reached and over: a monthly set-aside or one with no target never is. */
export const isReached = (goal: InvestmentGoalWithStats) => goal.isCompleted && goal.goalType !== "open_ended" && !isRecurringGoal(goal);

const isPaused = (goal: InvestmentGoalWithStats) => !goal.isActive && !goal.isCompleted;

/** Whether money can go into it now: running, and not yet reached. */
export const canDepositTo = (goal: InvestmentGoalWithStats) => !goal.ended && !isPaused(goal) && !isReached(goal);

/** Whether the user can take money out of it now: their own is in it, and it is running or kept for a time of need. */
export const canWithdrawFrom = (goal: InvestmentGoalWithStats) => !goal.ended && !isPaused(goal) && ownSaved(goal) > 0 && (!isReached(goal) || isCushion(goal));

/** How many payments the goal has behind it: its expenses, and the ones someone else paid, one to a debt. */
export const spentCount = (goal: InvestmentGoalWithStats, transactions: Transaction[]) =>
  goalExpenses(goal, transactions).length + (goal.covered ?? []).reduce((n, c) => n + Math.max(c.debtIds.length, 1), 0);

/** What an ended goal says about itself — its chip, its account, its closing day — the same on its card, its row and its sheet. */
export function useGoalEnd(goal: InvestmentGoalWithStats, formatCurrency: (n: number) => string) {
  const { t } = useTranslation();
  // Only what a page has loaded already: until then, the figure kept with the goal.
  const { data: transactions } = useTransactions({ fetch: false });
  const { ended } = goal;
  if (!ended) return undefined;
  const back = ended.how === "back";
  const { to } = ended;
  // What someone else paid was spent the day they paid: in the account, as it is in what was put in.
  const own = goalSpent(goal, transactions);
  const spent = round2(own + (goal.totalCovered ?? 0));
  const saved = formatCurrency(goalHeadline(goal).saved);
  const freed = to ? round2(ended.saved - to.amount) : 0;
  /** Collected, spent if any, where the rest went, and what of it is available again. */
  const wentTo = (it: GoalEndTo) =>
    [
      t("goalEnd.accountSaved", { saved }),
      ...(spent > 0.005 ? [t("goalEnd.accountSpent", { spent: formatCurrency(spent) })] : []),
      t("goalEnd.accountMoved", { amount: formatCurrency(it.amount), name: it.name }),
      ...(freed > 0.005 ? [t("goalEnd.accountFreed", { amount: formatCurrency(freed) })] : []),
    ].join(", ");
  /** It did not happen, and some of what it had paid never came back. */
  const lostSome = () => [t("goalEnd.accountSaved", { saved }), t("goalEnd.accountSpent", { spent: formatCurrency(spent) }), t("goalEnd.accountFreed", { amount: formatCurrency(ended.saved) })].join(", ");
  // The one figure its card shows for all that: what was spent, or else what left it another way.
  const box = back
    ? { key: "goalEnd.boxBack", amount: ended.saved }
    : to && spent <= 0.005
      ? { key: "goalEnd.boxMoved", amount: to.amount }
      : { key: "goalEnd.boxSpent", amount: spent };
  return {
    back,
    spent,
    box,
    chip: back ? `↩ ${t("goalEnd.notDone")}` : to && spent <= 0.005 ? `↪ ${t("goalEnd.moved")}` : `✓ ${t("goalEnd.done")}`,
    account: to ? wentTo(to) : back && own <= 0.005 ? t("goalEnd.accountBack", { saved, back: formatCurrency(ended.saved) }) : back ? lostSome() : t("goalEnd.account", { saved, spent: formatCurrency(spent) }),
    closedOn: t("goalEnd.closedOn", { date: formatDate(parseISODay(ended.on) ?? undefined) }),
  };
}

/**
 * What a goal still open says about its spending, the same on its card, row and sheet: filled and spent bit by bit
 * (`full`), spent from before it filled, or kept for a time of need (`cushion`).
 */
export function useGoalSpending(goal: InvestmentGoalWithStats, formatCurrency: (n: number) => string) {
  const { t } = useTranslation();
  const { data: transactions } = useTransactions({ fetch: false });
  if (goal.ended || !isSavingsGoal(goal)) return undefined;
  const left = ownSaved(goal);

  if (isCushion(goal)) {
    // Refilled only if it had once been full.
    const refills = !goal.isCompleted && goal.totalDeposited >= (goal.targetAmount ?? 0) - 0.005 && goal.totalWithdrawn > 0.005;
    if (!goal.isCompleted && !refills) return undefined;
    return {
      cushion: true as const,
      full: goal.isCompleted,
      chip: goal.isCompleted ? `${PUT_ASIDE_ICON} ${t("goalEnd.cushionReady")}` : t("goalEnd.cushionRefills"),
      title: goal.isCompleted ? t("goalEnd.cushionStays") : t("goalEnd.cushionMissing", { amount: formatCurrency(goal.remaining ?? 0) }),
      detail: undefined,
      line: undefined,
      spent: 0,
      left,
    };
  }

  if (!hasMoneyToEnd(goal) || (!goal.isCompleted && !goal.spentSoFar)) return undefined;
  const spent = round2(goalSpent(goal, transactions) + (goal.totalCovered ?? 0));
  const count = transactions && spentCount(goal, transactions);
  const line = t("goalEnd.spentLine", { spent: formatCurrency(spent), left: formatCurrency(left) });
  return {
    cushion: false as const,
    full: goal.isCompleted,
    chip: goal.isCompleted ? `${t("goalEnd.collected")} ✓` : undefined,
    title: goal.isCompleted ? t("goalEnd.collectedAll") : line,
    detail: !goal.isCompleted ? undefined : spent <= 0.005 ? t("goalEnd.nothingSpent") : count ? t("goalEnd.spentSoFar", { count }) : undefined,
    line: goal.isCompleted && spent <= 0.005 ? undefined : line,
    spent,
    left,
  };
}
