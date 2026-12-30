// Presentation helpers shared by InvestmentsPage and GoalsPage. Kept out of the
// component file so React Fast Refresh keeps working during development.

import type { InvestmentGoalWithStats, InvestmentGoalStatus } from "../../../shared/types/IndexTypes";
import { differenceInCalendarDays, differenceInCalendarMonths, endOfMonth, isSameDay, isSameMonth } from "date-fns";
import { firestoreToDate, firestoreToDateOrUndefined, dateFormat, formatDayNear, formatDayShort, type DateFormat } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { collected } from "../goalHolding";
import { goalPlanStart, type GoalStep } from "../investmentsUtils";
import i18n from "../../../i18n";

export const toDate = firestoreToDateOrUndefined;

// Not components, so the language comes from the shared i18n instance, not `useTranslation()`. Formatters are built once
// per language and kept: an `Intl` constructor is expensive, and these are called once per row.
const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

function dateFormatter(): DateFormat {
  return dateFormat("day", i18n.resolvedLanguage);
}

function relativeFormatter(): Intl.RelativeTimeFormat {
  const locale = i18n.resolvedLanguage ?? "en";
  const found = relativeFormatters.get(locale);
  if (found) return found;

  const made = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  relativeFormatters.set(locale, made);
  return made;
}

/** What the goal still asks for. Once it has paid something, «left» is what it holds: this is what is missing. */
export const toGo = (goal: Pick<InvestmentGoalWithStats, "remaining" | "spentSoFar">, formatCurrency: (n: number) => string) =>
  (goal.remaining ?? 0) > 0 ? i18n.t(goal.spentSoFar ? "goals.missingToGo" : "goals.leftToGo", { amount: formatCurrency(goal.remaining ?? 0) }) : undefined;

export const formatDate = (date?: Date) => (date ? dateFormatter().format(date) : "—");

/** "in 3 months", "12 days ago". Days up to a month, then months, then years: nobody says "in 340 days". */
export function relativeToNow(date: Date, now: Date = new Date()): string {
  const fmt = relativeFormatter();

  const days = differenceInCalendarDays(date, now);
  if (Math.abs(days) < 31) return fmt.format(days, "day");

  const months = differenceInCalendarMonths(date, now);
  if (Math.abs(months) < 12) return fmt.format(months, "month");

  // Rounded, not truncated: twenty months is nearer two years than one, and
  // "next year" for a date in the year after next is simply wrong.
  return fmt.format(Math.round(months / 12), "year");
}

// Colours are static, labels are not — resolving the label lazily means a
// language switch is picked up instead of being frozen at module-load time.
const STATUS_COLOR: Record<InvestmentGoalStatus, string> = {
  not_started: "secondary",
  on_track: "success",
  behind: "danger",
  ahead: "info",
  completed: "secondary",
};

const STATUS_LABEL_KEY: Record<InvestmentGoalStatus, string> = {
  not_started: "goals.notStarted",
  on_track: "goals.onTrack",
  behind: "goals.behind",
  ahead: "goals.ahead",
  completed: "common.completed",
};

export function getStatusConfig(status: InvestmentGoalStatus): { label: string; color: string } {
  return { label: i18n.t(STATUS_LABEL_KEY[status]), color: STATUS_COLOR[status] };
}

export function getGoalTypeLabel(goal: InvestmentGoalWithStats): string {
  if (goal.targetPeriod === "monthly") return i18n.t("investments.recurringMonthly");
  if (goal.targetPeriod === "yearly") return i18n.t("investments.recurringYearly");
  if (goal.goalType === "targeted") return i18n.t("categories.goal");
  return i18n.t("investments.tracking");
}


export interface GoalHeadline {
  /** What has gone in — this period for a recurring goal, in total otherwise. */
  saved: number;
  /** What it is measured against. Zero when the goal has no target at all. */
  target: number;
  /** The share of it, 0 to 100. */
  pct: number;
}

/**
 * The pair of figures a goal is read by, whichever view draws it. A recurring goal is measured against this period, not
 * its life; credit from an overpayment lowers what is due, arrears raise it — as on the card's bar.
 */
export function goalHeadline(goal: InvestmentGoalWithStats): GoalHeadline {
  const target = goal.targetAmount ?? 0;
  const recurring = goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly";

  if (!recurring) {
    // Ended, it reads what it had come to: the money itself has left it.
    return { saved: round2(collected(goal) + (goal.ended?.saved ?? 0)), target, pct: Math.min(Math.max(goal.percentageReached ?? 0, 0), 100) };
  }

  const saved = goal.currentPeriodSaved ?? 0;
  const due = Math.max(target - (goal.periodCredit ?? 0), 0) + (goal.arrears ?? 0);
  return { saved, target: due, pct: due > 0 ? Math.min((saved / due) * 100, 100) : goal.status !== "behind" ? 100 : 0 };
}

// The rate money has actually been going in at, and where that rate arrives.

/** Weeks in an average month — of 30.44 days. */
export const WEEKS_PER_MONTH = 30.44 / 7;

/** Months the goal has been running, never less than one: dividing by zero would make a new goal's pace infinite. */
export function monthsRunning(goal: Pick<InvestmentGoalWithStats, "createdAt">, now: Date = new Date()): number {
  const created = firestoreToDate(goal.createdAt);
  return Math.max((now.getFullYear() - created.getFullYear()) * 12 + (now.getMonth() - created.getMonth()), 1);
}

/**
 * What has gone in per month, on average: net of what was taken back, not of what the goal paid.
 * Undefined when nothing has been saved: a pace of zero is not a rate.
 */
export function savingPace(goal: Pick<InvestmentGoalWithStats, "createdAt" | "totalSaved" | "spentSoFar">, now: Date = new Date()): number | undefined {
  const saved = collected(goal);
  if (saved <= 0) return undefined;
  return round2(saved / monthsRunning(goal, now));
}

export interface Projection {
  /** The month the goal is reached at the current pace. */
  date: Date;
  /** Months past the deadline; absent when there is no deadline or it lands in time. */
  monthsLate?: number;
  /** Months to spare against the deadline. */
  monthsEarly?: number;
}

/**
 * When the goal lands at the rate it is being saved at; undefined with no target, nothing left to save or no pace yet.
 * Counted as `deadlinePace` counts: this month reaches the pace too, less what already went in, before each later month
 * adds a full one — from next month instead, a goal exactly on its monthly figure would read a month late.
 */
export function projectedFinish(goal: InvestmentGoalWithStats, now: Date = new Date()): Projection | undefined {
  if (goal.goalType === "open_ended" || goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly") return undefined;

  const remaining = goal.remaining ?? 0;
  if (remaining <= 0) return undefined;

  const pace = savingPace(goal, now);
  if (!pace || pace <= 0) return undefined;

  // In whole cents, so a pace that divides what is left exactly is not pushed
  // a month further by a float landing a hair above the whole number.
  const cents = (n: number) => Math.round(n * 100);
  const afterThisMonth = Math.max(cents(remaining) - Math.max(cents(pace) - cents(goal.currentPeriodSaved ?? 0), 0), 0);
  const monthsNeeded = Math.ceil(afterThisMonth / cents(pace));
  const date = new Date(now.getFullYear(), now.getMonth() + monthsNeeded, 1);

  const deadline = toDate(goal.deadline);
  if (!deadline) return { date };

  const gap = (date.getFullYear() - deadline.getFullYear()) * 12 + (date.getMonth() - deadline.getMonth());
  if (gap > 0) return { date, monthsLate: gap };
  if (gap < 0) return { date, monthsEarly: -gap };
  return { date };
}

/** What a goal still wants within this very month, in words: by its end, or by the deadline before it. Undefined when the step is for a later month. */
export function stillThisMonth(next: GoalStep | undefined, formatCurrency: (amount: number) => string, now: Date = new Date()): string | undefined {
  if (!next || !isSameMonth(next.by, now)) return undefined;
  const amount = formatCurrency(next.amount);
  return isSameDay(next.by, endOfMonth(now)) ? i18n.t("goals.stillThisMonth", { amount }) : i18n.t("goals.stillBy", { amount, date: formatDayShort(next.by, i18n.resolvedLanguage) });
}

/** Beside what a goal with nothing in asks a month: how many months are left, or the day it starts when that is ahead — the months it is shared over. */
export function whenFigure(goal: InvestmentGoalWithStats, now: Date = new Date()): { label: string; value: string } {
  const start = goalPlanStart(goal, now);
  if (start) return { label: i18n.t("goals.startsShort"), value: formatDayNear(start, i18n.resolvedLanguage, now) };
  return { label: i18n.t("goals.monthsLeftShort", { count: goal.monthsLeft ?? 0 }), value: String(goal.monthsLeft ?? 0) };
}

/** The monthly figure as a weekly one — a target you can act on this Saturday. */
export const perWeek = (monthly: number): number => round2(monthly / WEEKS_PER_MONTH);

/** Whole days since the last money went in. Undefined when none ever has. */
export function daysSinceContribution(goal: Pick<InvestmentGoalWithStats, "lastContributionDate">, now: Date = new Date()): number | undefined {
  const last = toDate(goal.lastContributionDate);
  return last ? Math.max(differenceInCalendarDays(now, last), 0) : undefined;
}
