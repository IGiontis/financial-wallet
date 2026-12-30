import { addMonths, startOfDay, startOfMonth } from "date-fns";
import { firestoreToDate, clampDay } from "../../../shared/utils/dates";
import { deadlinePace, goalPlanStart } from "../../budget/investmentsUtils";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { MAX_HORIZON_MONTHS } from "./horizon";

/**
 * What a goal wants from this month's money. For a recurring goal not `remaining`, which adds up the arrears of every
 * month since it was created (€200 a month, five months missed: €1,000), but this period's target less what has gone in.
 */
export function goalMonthlyNeed(goal: InvestmentGoalWithStats, now: Date = new Date()): number {
  if (goal.goalType === "open_ended") return 0;

  if (goal.targetPeriod === "monthly") {
    const target = goal.monthlyRequired ?? goal.targetAmount ?? 0;
    return round2(Math.max(target - (goal.currentPeriodSaved ?? 0), 0));
  }

  // A yearly target spread evenly; the year-to-date position belongs to the
  // Goals screen, not to one month's cash plan.
  if (goal.targetPeriod === "yearly") return round2((goal.yearlyRequired ?? goal.targetAmount ?? 0) / 12);

  // A deadline: this month's slice, less what already went in this month. Sliced by `deadlinePace`, shared with the Goals page.
  if (goal.deadline) return deadlineSlices(goal, now).thisMonth;

  return round2(goal.monthlyRequired ?? 0);
}

/** A goal with a deadline, sliced by the one rule every screen uses — see `deadlinePace`. */
const deadlineSlices = (goal: InvestmentGoalWithStats, now: Date) => deadlinePace(goal.remaining ?? 0, firestoreToDate(goal.deadline), goal.currentPeriodSaved ?? 0, now);

/** The full monthly target, ignoring what has already gone in this period. */
export function goalMonthlyTarget(goal: InvestmentGoalWithStats, now: Date = new Date()): number {
  if (goal.goalType === "open_ended") return 0;
  if (goal.targetPeriod === "monthly") return round2(goal.monthlyRequired ?? goal.targetAmount ?? 0);
  if (goal.targetPeriod !== "yearly" && goal.deadline) return deadlineSlices(goal, now).perMonth;
  return goalMonthlyNeed(goal, now);
}

export const plannableGoals = (goals: InvestmentGoalWithStats[]) => goals.filter((g) => g.isActive && !g.isCompleted);

/**
 * The slices of a goal that starts later: one a month from its start, on the day it starts on; undefined with no later
 * start. With a deadline, `deadlinePace` measured from the start; a monthly or yearly goal asks its usual figure.
 */
export function goalStartSlices(goal: InvestmentGoalWithStats, today: Date, end: Date, now: Date): { date: Date; amount: number }[] | undefined {
  const start = goalPlanStart(goal, today);
  if (!start || goal.goalType === "open_ended") return undefined;

  const deadline = goal.deadline ? firestoreToDate(goal.deadline) : undefined;
  const dated = !!deadline && goal.targetPeriod !== "monthly" && goal.targetPeriod !== "yearly";
  const pace = dated ? deadlinePace(goal.remaining ?? 0, deadline, 0, start) : undefined;
  const monthly = dated ? 0 : goalMonthlyTarget(goal, now);

  const slices: { date: Date; amount: number }[] = [];
  const last = deadline && dated ? startOfMonth(deadline) : undefined;
  for (let i = 0; i < MAX_HORIZON_MONTHS + 1; i++) {
    const month = addMonths(startOfMonth(start), i);
    if (month > end || (last && month > last)) break;
    const onDay = i === 0 ? start : clampDay(month.getFullYear(), month.getMonth(), start.getDate());
    // The deadline's month pays by the deadline: started on the 28th, due on the 10th, its last slice is on the 10th.
    const date = deadline && dated && onDay > startOfDay(deadline) ? startOfDay(deadline) : onDay;
    if (date > end) break;
    // The first month takes the rounding, as `deadlinePace` gives it.
    const amount = pace ? (i === 0 ? pace.thisMonth : pace.perMonth) : monthly;
    if (amount > 0) slices.push({ date, amount: round2(amount) });
  }
  return slices;
}

/**
 * The months ahead this goal still asks for money in: none after its deadline. Compared by month, as a deadline on the
 * 4th still wants that whole month's slice.
 */
export function goalMonthsAhead(goal: InvestmentGoalWithStats, months: Date[]): Date[] {
  if (!goal.deadline) return months;
  const last = startOfMonth(firestoreToDate(goal.deadline));
  return months.filter((month) => month <= last);
}
