import { clampDay } from "../../../shared/utils/dates";
import { MAX_HORIZON_MONTHS } from "./horizon";

/**
 * Money arriving on a known day, once or on a cadence. Income only: a cost on a date is a bill. Not spread as a monthly
 * rate, or €1,400 on 20 December would read as €117 a month. The date is stored as "YYYY-MM-DD".
 */
export interface OneOff {
  id: string;
  label: string;
  /** Always positive: it is money in. */
  amount: number;
  /** "YYYY-MM-DD" — the first day it lands, or the only one. */
  date: string;
  /** Months between repeats. Absent means it happens once. */
  every?: number;
  /** "YYYY-MM-DD" — the last day it may land. Absent means it keeps coming. */
  until?: string;
}

/** The longest gap a repeat may have: as far as the planner can look ahead. */
export const MAX_REPEAT_MONTHS = MAX_HORIZON_MONTHS;

/** A stored interval, or undefined when it is absent, nonsense, or out of range. */
export function repeatMonths(every: unknown): number | undefined {
  const months = typeof every === "number" ? Math.round(every) : NaN;
  return Number.isFinite(months) && months >= 1 && months <= MAX_REPEAT_MONTHS ? months : undefined;
}

/** i18n key and count for a cadence, so "every 12 months" reads as "every year". */
export function repeatLabel(months: number): { key: string; count: number } {
  if (months === 1) return { key: "planner.repeatEveryMonth", count: 1 };
  if (months % 12 === 0) return { key: months === 12 ? "planner.repeatEveryYear" : "planner.repeatEveryNYears", count: months / 12 };
  return { key: "planner.repeatEveryNMonths", count: months };
}

/** Parses a stored one-off date at local midnight, or undefined if it is rubbish. */
export function oneOffDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  // `new Date(2026, 1, 31)` silently becomes 3 March; reject rather than move it.
  return date.getMonth() === Number(m) - 1 && date.getDate() === Number(d) ? date : undefined;
}

/** Every day this entry lands inside a window. Stepped from the first date, so one on the 31st does not stay on the 28th after February. */
export function oneOffDates(oneOff: OneOff, from: Date, to: Date): Date[] {
  const first = oneOffDate(oneOff.date);
  if (!first) return [];

  const every = repeatMonths(oneOff.every);
  if (!every) return first >= from && first <= to ? [first] : [];

  const until = oneOffDate(oneOff.until ?? "");
  const last = until && until < to ? until : to;

  const dates: Date[] = [];
  // The window is at most ten years, so a monthly repeat lands 120 times; the
  // ceiling is only here so a corrupt interval cannot spin forever.
  for (let i = 0; i < 600; i++) {
    const date = clampDay(first.getFullYear(), first.getMonth() + i * every, first.getDate());
    if (date > last) break;
    if (date >= from) dates.push(date);
  }
  return dates;
}

/** The next time it lands on or after `from`, ignoring the horizon: tells "not in the months shown" from "finished". */
export function nextOneOffDate(oneOff: OneOff, from: Date): Date | undefined {
  const first = oneOffDate(oneOff.date);
  if (!first) return undefined;
  if (first >= from) return first;

  const every = repeatMonths(oneOff.every);
  if (!every) return undefined;
  const until = oneOffDate(oneOff.until ?? "");

  // Jump to the cycle that reaches `from` rather than walking every one of the
  // hundreds a monthly repeat entered years ago would have.
  const monthsGap = (from.getFullYear() - first.getFullYear()) * 12 + (from.getMonth() - first.getMonth());
  let cycle = Math.max(Math.floor(monthsGap / every), 0);

  // The floor can land just short — a day-of-month later in the month than
  // today's — so step on until it clears, which takes at most a cycle or two.
  for (let guard = 0; guard < 4; guard++, cycle++) {
    const date = clampDay(first.getFullYear(), first.getMonth() + cycle * every, first.getDate());
    if (date >= from) return until && date > until ? undefined : date;
  }
  return undefined;
}
