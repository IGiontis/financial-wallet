import { addDays, addMonths, addYears, differenceInCalendarDays, endOfMonth, getDaysInMonth, startOfDay, startOfMonth } from "date-fns";
import { monthNumber } from "../../../shared/utils/dates";
import { billBorn, expectedAmount, getDeadline, getInstallmentCount, getPeriodDueDate, getPeriodKey, getPeriodStart, installmentDueDates, isPausedOn, owedNowItems, periodRan, shiftPeriodStart, unpaidParts } from "../../bills/billsUtils";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";

/**
 * Every payment a bill asks for up to `to`: what is owed on `from` first, whichever period it is of (`owedNowItems`, as the
 * Bills page has it), then each later one on its day. Stepped by its own period, so custom intervals stay aligned; the day is
 * clamped afresh in each month: stepped from the date before, a bill due on the 31st would stay on the 30th.
 */
export function billOccurrences(bill: BillWithStatus, from: Date, to: Date): { date: Date; deadline: Date; amount: number }[] {
  const current = getPeriodStart(bill, from);
  if (!getPeriodDueDate(bill, current)) return [];

  const occurrences: { date: Date; deadline: Date; amount: number }[] = [];
  const add = (date: Date, amount: number) => void occurrences.push({ date, deadline: getDeadline(bill, date) ?? date, amount });
  // A part whose money came with an earlier one is listed as owed at 0 €: nothing to plan.
  for (const { date, amount } of owedNowItems(bill, from)) if (amount) add(date, amount);

  const periodTotal = round2(expectedAmount(bill));
  const born = billBorn(bill);
  // In parts, the last ones can fall inside the next period: a year due in November, in three, ends in January.
  const firstPeriod = getInstallmentCount(bill) > 1 ? shiftPeriodStart(bill, current, -1) : current;
  // A generous cap: a weekly bill over the longest view is ~160. The loop must not
  // depend on the data being sane.
  for (let i = 0; i < 200; i++) {
    const start = shiftPeriodStart(bill, firstPeriod, i);
    const due = getPeriodDueDate(bill, start);
    if (!due) break;
    const date = startOfDay(due);
    if (date > to) break;

    // The holiday house over the winter: not charged, so not in the plan. Asked
    // of the period's date, so a paused period takes all its instalments with it.
    if (isPausedOn(bill, date)) continue;

    const periodKey = getPeriodKey(bill, date);
    // Nothing of a period the bill was not there for.
    if (start < current && !periodRan(bill, start, born)) continue;
    const unpaid = unpaidParts(bill, bill.payments, periodKey, periodTotal);
    installmentDueDates(bill, date).forEach((partDate, index) => {
      const amount = unpaid.get(index);
      if (amount && partDate > from && partDate <= to) add(partDate, amount);
    });
  }

  return occurrences;
}

/**
 * A figure the user has written: "food, €200 a month". Costs only: a line of kind "income" is an older Planner's, left
 * in storage after `migratePlannerIncomes`, and nothing plans with it or shows it.
 */
export interface BudgetLine {
  id: string;
  label: string;
  /** Per month, always positive — `kind` carries the direction. */
  amount: number;
  kind: "income" | "expense";
  /** First month it runs, "YYYY-MM". Absent means it has always been running. */
  from?: string;
  /** Last month it runs, inclusive. Absent means it never stops. */
  to?: string;
  /** The season comes back on the same months every year. */
  yearly?: boolean;
  /** "YYYY-MM" — the last month a yearly season runs. Absent means it never stops. */
  until?: string;
  /** A yearly season's months, 0–11, which need not touch. When present `to` is not read, and `from` is where it begins. */
  months?: number[];
  /**
   * The categories it pays for, which make it a limit: the rest of the month is charged only what is still kept of it
   * (`keptOfLimit`), and a bill in one of them is paid out of it (`withBillsInside`). Absent or empty: a plain rate.
   */
  categoryIds?: string[];
  /** "YYYY-MM-DD", the day it was written: in that month a limit counts from then on (`daysOfLimit`). Absent on older lines. */
  since?: string;
}

/** Parses "YYYY-MM" to the first day of that month, or undefined if unusable. */
export function monthStart(value: string | undefined): Date | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const month = Number(match[2]) - 1;
  if (month < 0 || month > 11) return undefined;
  return new Date(Number(match[1]), month, 1);
}

/** A stretch of the window a line is charged over, as day offsets from today. */
export interface LineRange {
  from: number;
  to: number;
}

/** Trims a stretch to the window, or drops it when none of it is inside. */
function clampRange(from: number, to: number, days: number): LineRange | undefined {
  const start = Math.max(from, 0);
  const end = Math.min(to, days);
  return end >= start ? { from: start, to: end } : undefined;
}

/**
 * Every stretch of the window a line is charged over: one, or one per year for a yearly season. Empty means it costs
 * nothing here, and the caller says so with a note rather than drop the row.
 */
export function lineRanges(line: BudgetLine, today: Date, days: number): LineRange[] {
  const seasonStart = monthStart(line.from);
  if (line.yearly && seasonStart && line.months?.length) return pickedMonthRanges(line.months, seasonStart, monthStart(line.until), today, days);
  const seasonEnd = monthStart(line.to);
  if (!seasonStart && !seasonEnd) return [{ from: 0, to: days }];

  // Inclusive of the whole closing month: a season "to April" runs to 30 April.
  const endOfSeason = (month: Date) => differenceInCalendarDays(endOfMonth(month), today);

  // A repeat needs a month to repeat from. Without one there is nothing to add
  // a year to, so the line keeps its plain behaviour rather than guessing.
  if (!line.yearly || !seasonStart) {
    const once = clampRange(seasonStart ? differenceInCalendarDays(seasonStart, today) : 0, seasonEnd ? endOfSeason(seasonEnd) : days, days);
    return once ? [once] : [];
  }

  // A season with no end is a single month — one trip in August, rather than
  // August onwards forever, which is what a line with no season already means.
  const closes = seasonEnd && seasonEnd >= seasonStart ? seasonEnd : seasonStart;
  const stop = monthStart(line.until);
  const lastDay = stop ? Math.min(endOfSeason(stop), days) : days;

  // From the year the season last opened, not the year it was written, to skip the dead seasons between.
  const firstYear = Math.max(today.getFullYear() - seasonStart.getFullYear() - 1, 0);

  const ranges: LineRange[] = [];
  for (let year = firstYear; year < firstYear + 15; year++) {
    const from = differenceInCalendarDays(addYears(seasonStart, year), today);
    if (from > lastDay) break;

    const range = clampRange(from, Math.min(endOfSeason(addYears(closes, year)), lastDay), days);
    if (range) ranges.push(range);
  }
  return ranges;
}

/** The window's stretches of a season of months picked one by one: each picked month, whole; neighbours joined. */
function pickedMonthRanges(months: readonly number[], start: Date, stop: Date | undefined, today: Date, days: number): LineRange[] {
  const lastDay = stop ? Math.min(differenceInCalendarDays(endOfMonth(stop), today), days) : days;
  const ranges: LineRange[] = [];
  for (let month = start < startOfMonth(today) ? startOfMonth(today) : start; differenceInCalendarDays(month, today) <= lastDay; month = addMonths(month, 1)) {
    if (!months.includes(month.getMonth())) continue;
    const range = clampRange(differenceInCalendarDays(month, today), Math.min(differenceInCalendarDays(endOfMonth(month), today), lastDay), days);
    if (!range) continue;
    const previous = ranges[ranges.length - 1];
    if (previous && previous.to + 1 === range.from) previous.to = range.to;
    else ranges.push(range);
  }
  return ranges;
}

/** Months of budget between two day offsets, a part month as the fraction of its days, as in the window's `monthsCovered`. */
export function monthsBetween(today: Date, from: number, to: number): number {
  if (to < from) return 0;
  let months = 0;
  let cursor = startOfMonth(addDays(today, from));
  const last = addDays(today, to);

  while (cursor <= last) {
    const inMonth = getDaysInMonth(cursor);
    const first = Math.max(differenceInCalendarDays(cursor, today), from);
    const stop = Math.min(differenceInCalendarDays(addDays(cursor, inMonth - 1), today), to);
    if (stop >= first) months += (stop - first + 1) / inMonth;
    cursor = addMonths(cursor, 1);
  }
  return months;
}

/**
 * What the unpaid bills in a limit's categories take from it, by month: a limit of 200 with a 60 € bill in it costs 200,
 * not 260. Bills switched off take nothing. Counted to the end of the window's last month, as what a day of the limit
 * costs may not depend on how far ahead the plan looks.
 */
export function billsInsideLimit(line: BudgetLine, bills: BillWithStatus[], isOn: (id: string) => boolean, today: Date, end: Date): Map<number, number> {
  const byMonth = new Map<number, number>();
  const covered = new Set(line.categoryIds ?? []);
  if (covered.size === 0) return byMonth;
  for (const bill of bills) {
    if (!bill.isActive || !covered.has(bill.categoryId) || !isOn(bill.id)) continue;
    for (const occurrence of billOccurrences(bill, today, endOfMonth(end))) {
      // A late one is paid now, as the plan has it.
      const month = monthNumber(occurrence.date < today ? today : occurrence.date);
      byMonth.set(month, round2((byMonth.get(month) ?? 0) + occurrence.amount));
    }
  }
  return byMonth;
}

/**
 * A stretch of a monthly rate with each month's bills taken out, never under zero: bills dearer than the limit are
 * charged in full on their days, and the limit adds nothing. Months at the same rate stay one stretch.
 */
export function withBillsInside(today: Date, range: LineRange, amount: number, bills: Map<number, number>): (LineRange & { amount: number })[] {
  if (bills.size === 0) return [{ ...range, amount }];
  const out: (LineRange & { amount: number })[] = [];
  for (let from = range.from; from <= range.to; ) {
    const day = addDays(today, from);
    const to = Math.min(differenceInCalendarDays(endOfMonth(day), today), range.to);
    const rate = round2(Math.max(amount - (bills.get(monthNumber(day)) ?? 0), 0));
    const last = out[out.length - 1];
    if (last && last.amount === rate) last.to = to;
    else out.push({ from, to, amount: rate });
    from = to + 1;
  }
  return out;
}
