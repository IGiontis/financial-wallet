import { addDays, addMonths, differenceInCalendarDays, endOfMonth, startOfDay, startOfMonth } from "date-fns";
import { parseISODay, parseISOMonth, toISODay, toISOMonth, monthNumber, clampDay } from "../../../shared/utils/dates";
import { isPausedOn } from "../../bills/billsUtils";
import { type Income, WEEKEND_DAYS, everyOf, fridayBefore, withoutUndefined } from "./shape";

/** One expected arrival. */
export interface IncomeOccurrence {
  /** `income:{id}:{due}` — the key the Planner's per-occurrence words are kept under. */
  key: string;
  incomeId: string;
  /** The day it is expected, local midnight — the Friday before a weekend with `fridayBefore`. The 1st of its month when `undated`. */
  date: Date;
  /** Its own day by the schedule, "YYYY-MM-DD" — what «Ήρθε» writes into `incomeDue`. A weekend does not move it. */
  due: string;
  /** The month it is for, "YYYY-MM". An arrival counts here, whenever it came. */
  forMonth: string;
  /** The income's own figure — see `expectedAmount` for what to plan with. */
  amount: number;
  /**
   * Carried over from the Planner without a day: expected somewhere in its month, never late, and the page asks for a day.
   */
  undated?: boolean;
}

export const incomeOccurrenceKey = (incomeId: string, due: string) => `income:${incomeId}:${due}`;

/** The first day it can come. */
export function incomeStart(income: Pick<Income, "start">): Date | undefined {
  return parseISODay(income.start) ?? parseISOMonth(income.start) ?? undefined;
}

/** The last day it can come: the end of its last month. */
export function incomeEnd(income: Pick<Income, "end">): Date | undefined {
  const month = income.end ? parseISOMonth(income.end) : null;
  return month ? endOfMonth(month) : undefined;
}

/** A guard on every walk below, so a corrupt value cannot spin for ever. */
const MAX_STEPS = 5000;

/**
 * Every time this income is expected between two days, both included. Stepped from the start's period index, so a salary on
 * the 31st does not slip to the 28th after February. With `fridayBefore` the window is asked of the expected day; the
 * start, end, pause and month stay with its own: Sunday 1 November's pay, on Friday 30 October, is November's.
 */
export function incomeOccurrences(income: Income, from: Date, to: Date): IncomeOccurrence[] {
  const first = incomeStart(income);
  if (!first) return [];
  const since = startOfDay(from);
  const lower = first > since ? first : since;
  const last = incomeEnd(income);
  const reach = income.fridayBefore ? addDays(to, WEEKEND_DAYS) : to;
  const upper = last && last < reach ? last : reach;
  if (upper < lower) return [];

  const every = everyOf(income);
  const dates: { own: Date; date: Date; undated: boolean }[] = [];
  const push = (own: Date, undated = false) => {
    if (own < lower || own > upper || isPausedOn({ pause: income.pause }, own)) return;
    const date = income.fridayBefore && !undated ? fridayBefore(own) : own;
    if (date >= since && date <= to) dates.push({ own, date, undated });
  };

  switch (income.frequency) {
    case "monthly": {
      const anchor = monthNumber(first);
      // Jump straight to the cycle that reaches the window, rather than walking
      // every month since a salary set up years ago.
      let k = Math.max(0, Math.floor((monthNumber(lower) - anchor) / every));
      for (let step = 0; step < MAX_STEPS; step++, k++) {
        const m = anchor + k * every;
        const year = Math.floor(m / 12);
        const month = m % 12;
        const date = income.day ? clampDay(year, month, income.day) : new Date(year, month, 1);
        if (date > upper) break;
        push(date, !income.day);
      }
      break;
    }
    case "yearly": {
      const month = income.month ?? first.getMonth();
      let k = Math.max(0, Math.floor((lower.getFullYear() - first.getFullYear()) / every));
      for (let step = 0; step < MAX_STEPS; step++, k++) {
        const year = first.getFullYear() + k * every;
        const date = income.day ? clampDay(year, month, income.day) : new Date(year, month, 1);
        if (date > upper) break;
        push(date, !income.day);
      }
      break;
    }
    case "weekly": {
      // The first such weekday on or after the start; "every 2 weeks" counts
      // from that one, which is the only way two people agree which weeks.
      const weekday = income.day ?? first.getDay();
      const firstDay = addDays(first, (weekday - first.getDay() + 7) % 7);
      const stride = 7 * every;
      let k = Math.max(0, Math.floor(differenceInCalendarDays(lower, firstDay) / stride));
      for (let step = 0; step < MAX_STEPS; step++, k++) {
        const date = addDays(firstDay, k * stride);
        if (date > upper) break;
        push(date);
      }
      break;
    }
  }

  return dates.map(({ own, date, undated }) => {
    const due = toISODay(own);
    return withoutUndefined({ key: incomeOccurrenceKey(income.id, due), incomeId: income.id, date, due, forMonth: toISOMonth(own), amount: income.amount, undated: undated || undefined });
  });
}

/** A time's own day by the schedule: the day that says which month or year it is for. */
export const ownDay = (occurrence: Pick<IncomeOccurrence, "due" | "date">): Date => parseISODay(occurrence.due) ?? occurrence.date;

/** Every time that is *for* the months from `from`'s to `to`'s, whichever day a weekend brought it forward to. */
export function occurrencesForMonths(income: Income, from: Date, to: Date): IncomeOccurrence[] {
  const [first, last] = [toISOMonth(from), toISOMonth(to)];
  return incomeOccurrences(income, addDays(startOfMonth(from), -WEEKEND_DAYS), endOfMonth(to)).filter((o) => o.forMonth >= first && o.forMonth <= last);
}

/** The next time it comes on or after `from`, looking up to five years ahead. */
export function nextIncomeOccurrence(income: Income, from: Date): IncomeOccurrence | undefined {
  return incomeOccurrences(income, from, addMonths(from, 60))[0];
}

/**
 * The first time it comes, while that is still ahead: until then it is not running. Undefined once it has come, or with no
 * start at all.
 */
export function incomeStartsLater(income: Income, now: Date): Date | undefined {
  const start = incomeStart(income);
  if (!start) return undefined;
  const today = startOfDay(now);
  // A first time on a weekend may come before the start itself.
  const from = addDays(start, -WEEKEND_DAYS);
  if (from <= today && incomeOccurrences(income, from, today).length > 0) return undefined;
  const first = nextIncomeOccurrence(income, from > today ? from : today);
  return first && first.date > today ? first.date : undefined;
}

/** Its last month, while that is still to come (or is this one): «Λήγει Μαρ 2027». */
export function incomeEndsOn(income: Pick<Income, "end">, now: Date): Date | undefined {
  const last = income.end ? parseISOMonth(income.end) : null;
  return last && last >= startOfMonth(now) ? last : undefined;
}
