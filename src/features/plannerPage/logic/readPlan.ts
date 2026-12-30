import { round2 } from "../../../shared/utils/rounding";
import type { PlannerPlan } from "./planTypes";

/**
 * The line under the verdict: an i18n key and its raw figures. A plan that goes under gives the first day under zero,
 * with the outgoing that caused it, and the lowest point with its own day; one that never does gives its low point.
 */
export type HeroSubline =
  | { key: "planner.dipsOn" | "planner.dipsOnBill"; date: Date; name?: string; lowest: number; lowestOn: Date }
  | { key: "planner.lowestPoint"; lowest: number; lowestOn: Date };

export function heroSubline(plan: Pick<PlannerPlan, "breaksOn" | "breakingEvent" | "lowestBalance" | "lowestOn">): HeroSubline {
  if (plan.breaksOn) {
    return { key: plan.breakingEvent ? "planner.dipsOnBill" : "planner.dipsOn", date: plan.breaksOn, name: plan.breakingEvent?.label, lowest: plan.lowestBalance, lowestOn: plan.lowestOn };
  }
  return { key: "planner.lowestPoint", lowest: plan.lowestBalance, lowestOn: plan.lowestOn };
}

/** One bar-pair of a month: what arrived, what left, where it ended. Kept apart, as the net hides why a month is tight. */
export interface PlanPeriod {
  /** "2026-09", or "2026-Q4" when bucketed. */
  key: string;
  start: Date;
  income: number;
  /** Positive: what left, drawn downward. */
  outgoing: number;
  /** Running balance at the end of the period. */
  balance: number;
}

/** Above this many months, quarters: summed, never sampled. */
export const QUARTER_ABOVE_MONTHS = 18;

const quarterOf = (date: Date) => Math.floor(date.getMonth() / 3);

export function planPeriods(plan: Pick<PlannerPlan, "events" | "points" | "months" | "openingBalance">): PlanPeriod[] {
  const byQuarter = plan.months > QUARTER_ABOVE_MONTHS;

  const keyOf = (date: Date) => (byQuarter ? `${date.getFullYear()}-Q${quarterOf(date) + 1}` : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  const startOf = (date: Date) => (byQuarter ? new Date(date.getFullYear(), quarterOf(date) * 3, 1) : new Date(date.getFullYear(), date.getMonth(), 1));

  const periods = new Map<string, PlanPeriod>();
  const at = (date: Date) => {
    const key = keyOf(date);
    let period = periods.get(key);
    if (!period) {
      period = { key, start: startOf(date), income: 0, outgoing: 0, balance: 0 };
      periods.set(key, period);
    }
    return period;
  };

  // Totalled raw and rounded once at the end: rounding on every addition drifts the bars from the totals the rows report.
  for (const event of plan.events) {
    const period = at(event.date);
    if (event.amount > 0) period.income += event.amount;
    else period.outgoing -= event.amount;
  }

  // The closing balance is the last point inside the period: the budget lines accrue daily and are never events. `measured`
  // is kept apart from the figure, as a balance of zero is not a period the walk never reached.
  const measured = new Set<string>();
  for (const point of plan.points) {
    const period = at(point.date);
    period.balance = point.balance;
    // The budget lines land on no date, so they reach the bars this way or not at all.
    period.income += point.accruedIn;
    period.outgoing += point.accruedOut;
    measured.add(period.key);
  }

  const ordered = Array.from(periods.values()).sort((a, b) => a.start.getTime() - b.start.getTime());
  for (const period of ordered) {
    period.income = round2(period.income);
    period.outgoing = round2(period.outgoing);
  }

  // A period the walk did not reach carries the previous one forward, so the
  // line stays flat through a quiet stretch rather than dropping to zero.
  let running = plan.openingBalance;
  for (const period of ordered) {
    if (!measured.has(period.key)) period.balance = running;
    running = period.balance;
  }

  return ordered;
}
