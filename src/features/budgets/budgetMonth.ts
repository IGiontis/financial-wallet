import { addMonths, differenceInCalendarDays, endOfMonth, isSameMonth, startOfMonth } from "date-fns";
import type { Transaction } from "../../shared/types/IndexTypes";
import { lineMonthSpend } from "../plannerPage/lineSpending";
import { lineRanges, MAX_REPEAT_MONTHS, type BudgetLine } from "../plannerPage/plannerUtils";
import { round2 } from "../../shared/utils/rounding";

// One month of the Planner's limits (every line with categories) and what each has taken. Nothing of its own is
// stored: the lines are `planner-lines`, the spending is `lineMonthSpend`, so the two pages agree to the cent.

/** How close a limit is to its end: under 80%, from 80% up to it, past it. */
export type LimitState = "ok" | "near" | "over";

/** The share of a limit past which it is «κοντά» — shown amber, with «!». */
export const NEAR_SHARE = 0.8;

export interface LimitRow {
  line: BudgetLine;
  /** The month's limit — the line's amount. */
  limit: number;
  /** What its categories took in the month. */
  spent: number;
  /** limit − spent: below zero when the limit was passed. */
  left: number;
  /** spent ÷ limit, 0 when there is no limit to measure against. */
  share: number;
  state: LimitState;
  /** This month only, and only while something is left: what is left ÷ the days left, today included. */
  perDay?: number;
}

export interface BudgetMonth {
  rows: LimitRow[];
  /** The rows added up. */
  limit: number;
  spent: number;
  left: number;
  /** This month only: the days still to come, today included. */
  daysLeft?: number;
  /** Lines running this month with no categories: nothing about them can be measured. */
  unmeasured: BudgetLine[];
  /** Lines that do not run this month: `later` in a month still to come, `ended` in none from here on. They count in nothing. */
  elsewhere: { line: BudgetLine; status: "later" | "ended" }[];
}

/** Does a line run in any month after `month`, as far as the planner looks? */
function runsAfter(line: BudgetLine, month: Date): boolean {
  const next = startOfMonth(addMonths(month, 1));
  return lineRanges(line, next, differenceInCalendarDays(addMonths(next, MAX_REPEAT_MONTHS), next)).length > 0;
}

/** Does a line run in this month? A season only in its months, a plain line always. */
export function lineRunsIn(line: BudgetLine, month: Date): boolean {
  const first = startOfMonth(month);
  return lineRanges(line, first, differenceInCalendarDays(endOfMonth(first), first)).length > 0;
}

export function limitState(spent: number, limit: number): LimitState {
  if (spent > limit) return "over";
  return limit > 0 && spent >= limit * NEAR_SHARE ? "near" : "ok";
}

/**
 * One month of limits. A line that runs in the month is a limit if it has categories, in stored order, or else
 * listed as `unmeasured`. Income lines an older Planner left behind are skipped, as the Planner skips them.
 */
export function budgetMonth(lines: BudgetLine[], transactions: Transaction[], month: Date, now: Date): BudgetMonth {
  const running = lines.filter((line) => line.kind !== "income" && lineRunsIn(line, month));
  const current = isSameMonth(month, now);
  const daysLeft = current ? differenceInCalendarDays(endOfMonth(now), now) + 1 : undefined;

  const rows: LimitRow[] = running
    .filter((line) => (line.categoryIds?.length ?? 0) > 0)
    .map((line) => {
      const limit = round2(line.amount);
      const spent = lineMonthSpend(line, transactions, month).total;
      const left = round2(limit - spent);
      return {
        line,
        limit,
        spent,
        left,
        share: limit > 0 ? spent / limit : 0,
        state: limitState(spent, limit),
        ...(daysLeft && left > 0 ? { perDay: round2(left / daysLeft) } : {}),
      };
    });

  const limit = round2(rows.reduce((sum, row) => sum + row.limit, 0));
  const spent = round2(rows.reduce((sum, row) => sum + row.spent, 0));
  return {
    rows,
    limit,
    spent,
    left: round2(limit - spent),
    ...(daysLeft ? { daysLeft } : {}),
    unmeasured: running.filter((line) => (line.categoryIds?.length ?? 0) === 0),
    elsewhere: lines
      .filter((line) => line.kind !== "income" && !lineRunsIn(line, month))
      .map((line) => ({ line, status: runsAfter(line, month) ? ("later" as const) : ("ended" as const) })),
  };
}
