import { addDays, addMonths, endOfMonth, getDaysInMonth, startOfDay } from "date-fns";

/** How far ahead to look, in months: any count, not only the offered ones. */
export type PlannerHorizon = number;

/** The offered ones. Anything else is typed in and equally valid. */
export const PLANNER_HORIZONS: readonly number[] = [1, 3, 6, 12, 24, 36] as const;

/** The shortest that can be typed in. */
export const MIN_HORIZON_MONTHS = 1;
/** Only the month you are in, to its last day: any count of months reaches into the next one, except on the 1st (`horizonEnd`). */
export const THIS_MONTH: PlannerHorizon = 0;
/** Ten years. Past this the daily walk below is tens of thousands of points for a line nobody can read. */
export const MAX_HORIZON_MONTHS = 120;

/** The stored horizon, narrowed: an older version's value ("1m" is still understood) could reach `addMonths` as NaN. Unusable: the shortest. */
export function asHorizon(value: unknown): PlannerHorizon {
  const raw = typeof value === "string" ? Number(/^(\d+)m?$/.exec(value.trim())?.[1] ?? NaN) : value;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return MIN_HORIZON_MONTHS;
  if (Math.round(raw) === THIS_MONTH) return THIS_MONTH;
  return Math.min(Math.max(Math.round(raw), MIN_HORIZON_MONTHS), MAX_HORIZON_MONTHS);
}

export const horizonMonths = (horizon: PlannerHorizon): number => asHorizon(horizon);

/**
 * Last day covered: the end of the month that holds the day before "today plus N months". 30 Sep, 1 month → 31 Oct;
 * 1 Sep, 1 → 30 Sep; 14 Aug, 1 → 30 Sep, 6 → 28 Feb. `addMonths` clamps (31 Aug + 6 months is 28 Feb), which keeps a
 * start on the 29th–31st in the right month.
 */
export function horizonEnd(horizon: PlannerHorizon, now: Date = new Date()): Date {
  if (asHorizon(horizon) === THIS_MONTH) return endOfMonth(startOfDay(now));
  return endOfMonth(addDays(addMonths(startOfDay(now), horizonMonths(horizon)), -1));
}

/** How finely the balance line is sampled: a point a day is unreadable over years. The walk underneath stays daily, so no figure changes. */
export type PointStep = "day" | "week" | "month";

/** The longest window still drawn a day at a time: three months and the rest of this one never pass four whole months, 123 days at most. */
export const DAILY_POINTS_MAX_DAYS = 123;

export function pointStepFor(days: number): PointStep {
  if (days <= DAILY_POINTS_MAX_DAYS) return "day";
  if (days <= 550) return "week";
  return "month";
}

/** Last day of a week or a month — the balance at the end of the period. */
export function isPointBoundary(step: PointStep, date: Date, offset: number): boolean {
  if (step === "day") return true;
  // The last day of a month is a point whatever the step: the page reads a month's closing balance off the last point
  // inside it, and a weekly one can be six days early, on the wrong side of a payday.
  if (date.getDate() === getDaysInMonth(date)) return true;
  return step === "week" && offset % 7 === 6;
}
