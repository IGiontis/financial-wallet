import { addMonths, addWeeks, addYears, differenceInCalendarWeeks, getISOWeek, getISOWeekYear, startOfWeek } from "date-fns";
import type { Bill, BillWithStatus } from "../../../shared/types/IndexTypes";
import { firestoreToDate, startOfDay } from "../../../shared/utils/dates";

// A bill repeats every `intervalCount` periods of `frequency`. Buckets are anchored to the bill's anchorDate (or
// createdAt), so "every 2 months" always lands on the same pair of months rather than drifting with the calendar.

export const getIntervalCount = (bill: Pick<Bill, "intervalCount">) => Math.max(1, Math.round(bill.intervalCount ?? 1));

/** Months in one period of the bill — what the instalments have to fit inside. */
export function periodMonths(bill: Pick<Bill, "frequency" | "intervalCount">): number {
  if (bill.frequency === "weekly") return 0;
  return getIntervalCount(bill) * (bill.frequency === "yearly" ? 12 : 1);
}

const getAnchor = (bill: Pick<Bill, "anchorDate" | "createdAt">): Date => firestoreToDate(bill.anchorDate ?? bill.createdAt);

/** First day of the period bucket that `date` falls into. */
export function getPeriodStart(bill: Pick<Bill, "frequency" | "intervalCount" | "anchorDate" | "createdAt">, date: Date): Date {
  const interval = getIntervalCount(bill);
  const anchor = getAnchor(bill);

  switch (bill.frequency) {
    case "monthly": {
      const anchorMonths = anchor.getFullYear() * 12 + anchor.getMonth();
      const dateMonths = date.getFullYear() * 12 + date.getMonth();
      const bucket = Math.floor((dateMonths - anchorMonths) / interval);
      return addMonths(new Date(anchor.getFullYear(), anchor.getMonth(), 1), bucket * interval);
    }
    case "yearly": {
      const bucket = Math.floor((date.getFullYear() - anchor.getFullYear()) / interval);
      return addYears(new Date(anchor.getFullYear(), 0, 1), bucket * interval);
    }
    case "weekly": {
      const anchorWeekStart = startOfWeek(anchor, { weekStartsOn: 1 });
      const weeksSince = differenceInCalendarWeeks(date, anchorWeekStart, { weekStartsOn: 1 });
      const bucket = Math.floor(weeksSince / interval);
      return addWeeks(anchorWeekStart, bucket * interval);
    }
  }
}

/** The bucket start `steps` whole periods after `start` (negative steps go back). */
export function shiftPeriodStart(bill: Pick<Bill, "frequency" | "intervalCount">, start: Date, steps: number): Date {
  const distance = getIntervalCount(bill) * steps;
  switch (bill.frequency) {
    case "weekly":
      return addWeeks(start, distance);
    case "monthly":
      return addMonths(start, distance);
    case "yearly":
      return addYears(start, distance);
  }
}

// A bill is "paid this period" when a payment exists for the key of the period the date falls in. Keys come from the bucket
// start, so for interval = 1 they are the plain calendar keys.

export function getPeriodKey(bill: Pick<Bill, "frequency" | "intervalCount" | "anchorDate" | "createdAt">, date: Date): string {
  const start = getPeriodStart(bill, date);
  switch (bill.frequency) {
    case "monthly":
      return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
    case "yearly":
      return `${start.getFullYear()}`;
    case "weekly":
      // ISO week — the week-year can differ from the calendar year around Jan 1.
      return `${getISOWeekYear(start)}-W${String(getISOWeek(start)).padStart(2, "0")}`;
  }
}

export function getCurrentPeriodKey(bill: Pick<Bill, "frequency" | "intervalCount" | "anchorDate" | "createdAt">, now: Date = new Date()): string {
  return getPeriodKey(bill, now);
}

// A soft hint: undefined when the user left the due day blank.

/**
 * Due date of the period `date` falls in, whether or not it has gone past. `getNextDueDate` rolls forward once the day is
 * behind us, which hides a payment that is late or, with grace, still perfectly payable.
 */
export function getPeriodDueDate(bill: Bill, date: Date = new Date()): Date | undefined {
  const { frequency, dueDay, dueMonth } = bill;
  if (dueDay == null) return undefined; // weekly: dueDay holds the weekday (0–6)

  const periodStart = getPeriodStart(bill, date);
  if (frequency === "weekly") return weekdayWithin(periodStart, dueDay);
  if (frequency === "monthly") return clampDayOfMonth(periodStart.getFullYear(), periodStart.getMonth(), dueDay);

  if (dueMonth == null) return undefined;
  return clampDayOfMonth(periodStart.getFullYear(), dueMonth, dueDay);
}

export function getNextDueDate(bill: Bill, now: Date = new Date(), skipCurrentPeriod = false): Date | undefined {
  const candidate = getPeriodDueDate(bill, now);
  if (candidate === undefined) return undefined;
  if (!skipCurrentPeriod && candidate >= startOfDay(now)) return candidate;

  const interval = getIntervalCount(bill);
  const periodStart = getPeriodStart(bill, now);

  switch (bill.frequency) {
    case "weekly":
      return weekdayWithin(addWeeks(periodStart, interval), bill.dueDay!);
    case "monthly": {
      const next = addMonths(periodStart, interval);
      return clampDayOfMonth(next.getFullYear(), next.getMonth(), bill.dueDay!);
    }
    case "yearly":
      return clampDayOfMonth(periodStart.getFullYear() + interval, bill.dueMonth!, bill.dueDay!);
  }
}

// The due date is when a bill lands; the deadline is the last day the money has to be there. For most utilities those are
// weeks apart; a subscription has no gap at all. Cash is planned against the deadline.

/** Days of slack after the due date. 0 = the payment cannot be late at all. */
export const getGraceDays = (bill: Pick<Bill, "graceDays">) => Math.max(0, Math.round(bill.graceDays ?? 0));

/** True when missing the day has immediate consequences (subscriptions). */
export const isHardDeadline = (bill: Pick<Bill, "graceDays">) => getGraceDays(bill) === 0;

export function getDeadline(bill: Pick<Bill, "graceDays">, nextDueDate: Date | undefined): Date | undefined {
  if (!nextDueDate) return undefined;
  const grace = getGraceDays(bill);
  if (grace === 0) return nextDueDate;
  const r = new Date(nextDueDate);
  r.setDate(r.getDate() + grace);
  return r;
}

/** The given weekday (0=Sun…6=Sat) inside the week that starts at `weekStart`. */
function weekdayWithin(weekStart: Date, weekday: number): Date {
  const mondayBased = (weekday + 6) % 7; // Monday-started weeks
  const r = new Date(weekStart);
  r.setDate(weekStart.getDate() + mondayBased);
  return startOfDay(r);
}

// Handles months that don't have the requested day (e.g. day 31 in February).
export function clampDayOfMonth(year: number, month: number, day: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, lastDay));
}

/**
 * The first period a bill can be owed for: the later of where its periods start counting and the day it was added. Earlier
 * months were simply not recorded, and treating them as unpaid invents a debt.
 */
export function billBorn(bill: BillWithStatus): Date {
  const anchored = getPeriodStart(bill, firestoreToDate(bill.anchorDate ?? bill.createdAt));
  const added = getPeriodStart(bill, firestoreToDate(bill.createdAt ?? bill.anchorDate));
  return added > anchored ? added : anchored;
}

/**
 * Whether the period that opens on `start` can be asked for: not from before the bill (`billBorn`), unless something was paid
 * for it — a year in parts, added after the first ones, still owes the last.
 */
export function periodRan(bill: BillWithStatus, start: Date, born: Date): boolean {
  return start >= born || bill.payments.some((p) => p.periodKey === getPeriodKey(bill, start));
}
