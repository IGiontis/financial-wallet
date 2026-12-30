import type { Bill, BillPause } from "../../../shared/types/IndexTypes";
import { firestoreToDate, parseISOMonth, monthNumber } from "../../../shared/utils/dates";
import { getIntervalCount, getPeriodStart, shiftPeriodStart, getPeriodDueDate } from "./periods";

// Everything below asks one question, `isPausedOn`, so the list, the forecast, the arrears, the calendar and the planner
// cannot disagree about which months are owed. A paused month is one the bill does not exist in; a payment made in one
// anyway is still a payment.

const monthFromNumber = (n: number) => new Date(Math.floor(n / 12), n % 12, 1);

interface PauseBounds {
  from: number;
  /** Absent on a pause that does not come back, and on a yearly one. */
  to?: number;
  /** Yearly only: which calendar months are off, indexed 0–11. */
  off?: boolean[];
}

/** The calendar months a list picks, as twelve flags; undefined when it picks none it can use. */
function monthFlags(months: readonly number[]): boolean[] | undefined {
  const off = Array.from({ length: 12 }, (_, m) => months.includes(m));
  return off.some(Boolean) ? off : undefined;
}

/**
 * The pause as month numbers, or undefined when there is nothing usable. Unreadable data switches the pause off: a bill
 * wrongly shown as owed is visible and fixable, one wrongly hidden is a missed payment.
 */
function pauseBounds(pause: BillPause | undefined): PauseBounds | undefined {
  if (!pause) return undefined;
  const from = parseISOMonth(pause.from ?? "");
  if (!from) return undefined;
  if (pause.yearly && pause.months) {
    const off = monthFlags(pause.months);
    return off ? { from: monthNumber(from), off } : undefined;
  }
  if (!pause.to) return { from: monthNumber(from) };

  const to = parseISOMonth(pause.to);
  if (!to) return undefined;

  // Only the months matter for a yearly pause: November to March is five months
  // whichever years the two ends were typed with.
  if (pause.yearly) {
    const length = ((to.getMonth() - from.getMonth() + 12) % 12) + 1;
    return { from: monthNumber(from), off: Array.from({ length: 12 }, (_, m) => (m - from.getMonth() + 12) % 12 < length) };
  }

  return monthNumber(to) < monthNumber(from) ? undefined : { from: monthNumber(from), to: monthNumber(to) };
}

/** A yearly pause's months off, 0–11 in the year's order — picked one by one, or the run a stored `from`–`to` covers. */
export function yearlyPauseMonths(pause: Pick<BillPause, "from" | "to" | "months">): number[] {
  if (pause.months) return [...pause.months].sort((a, b) => a - b);
  const from = parseISOMonth(pause.from ?? "");
  const to = parseISOMonth(pause.to ?? "");
  if (!from || !to) return [];
  const length = ((to.getMonth() - from.getMonth() + 12) % 12) + 1;
  return Array.from({ length }, (_, i) => (from.getMonth() + i) % 12).sort((a, b) => a - b);
}

/** What says when a bill is charged; a plain pause (an income's) has no cycle of its own. */
type Charged = Pick<Bill, "pause" | "startsOn"> & Partial<Pick<Bill, "frequency" | "intervalCount" | "anchorDate" | "createdAt">>;

/** The first day a bill can be charged: its `startsOn`, or where the first cycle of a bill every N periods begins if that is later. */
export function chargedFrom({ startsOn, frequency, intervalCount, anchorDate, createdAt }: Charged): Date | undefined {
  const start = startsOn ? (parseISOMonth(startsOn) ?? undefined) : undefined;
  if (!frequency || !anchorDate || getIntervalCount({ intervalCount }) === 1) return start;
  const cycle = getPeriodStart({ frequency, intervalCount, anchorDate, createdAt: createdAt ?? anchorDate }, firestoreToDate(anchorDate));
  return start && start > cycle ? start : cycle;
}

/** The day a bill starts, when that is still ahead of `now`. */
export function startsLater(bill: Charged, now: Date = new Date()): Date | undefined {
  const start = chargedFrom(bill);
  return start && start > now ? start : undefined;
}

/**
 * True when the bill is not charged in the month `date` falls in: paused, or before it starts (`chargedFrom`). Nothing before
 * the pause's `from` is ever paused, yearly or not, so setting one today cannot erase a winter that was owed.
 */
export function isPausedOn(bill: Charged, date: Date): boolean {
  const month = monthNumber(date);
  const start = chargedFrom(bill);
  if (start && date < start) return true;

  const bounds = pauseBounds(bill.pause);
  if (!bounds) return false;

  if (month < bounds.from) return false;
  if (bounds.off) return bounds.off[month % 12];
  return bounds.to === undefined || month <= bounds.to;
}

/** How far a pause is walked looking for the bill to come back — ten years of weekly bills. */
const MAX_PAUSE_WALK = 520;

/**
 * The first period due on or after `due` that is actually charged; undefined when the bill never comes back. Walks by the
 * bill's own periods, so a bill every two months resumes on its own cycle, not on the month after the pause.
 */
export function firstUnpausedDue(bill: Bill, due: Date): Date | undefined {
  if (!isPausedOn(bill, due)) return due;

  // Not started yet and never paused: it simply comes on its start. Paused for
  // good, it may never come back.
  const bounds = pauseBounds(bill.pause);
  if (bounds && !bounds.off && bounds.to === undefined && monthNumber(due) >= bounds.from) return undefined;

  const periodStart = getPeriodStart(bill, due);
  for (let step = 1; step <= MAX_PAUSE_WALK; step++) {
    const start = shiftPeriodStart(bill, periodStart, step);
    const next = getPeriodDueDate(bill, start) ?? start;
    if (!isPausedOn(bill, next)) return next;
  }
  return undefined;
}

/**
 * Share of the coming twelve months' payments that are actually charged, 0–1: what turns a pause into a monthly figure (€60
 * off November to March is charged 7 months in 12, so €35 a month). Counted in payments, not months: a bill every two
 * months with one of its six payments in the pause is five sixths.
 */
export function chargedShare(bill: Bill, now: Date = new Date()): number {
  if (!pauseBounds(bill.pause) && !startsLater(bill, now)) return 1;

  const windowStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const windowEnd = new Date(now.getFullYear(), now.getMonth() + 12, 1);

  let total = 0;
  let charged = 0;
  let start = getPeriodStart(bill, windowStart);
  for (let i = 0; i < MAX_PAUSE_WALK; i++) {
    const due = getPeriodDueDate(bill, start) ?? start;
    if (due >= windowEnd) break;
    if (due >= windowStart) {
      total += 1;
      if (!isPausedOn(bill, due)) charged += 1;
    }
    start = shiftPeriodStart(bill, start, 1);
  }

  return total === 0 ? 1 : charged / total;
}

/** Where a pause stands today — what the list's badge says. */
export interface PauseStretch {
  /** Off right now, gone for good, or coming up. */
  state: "paused" | "ended" | "upcoming";
  /** First month off. */
  from: Date;
  /** Last month off. Absent when it does not come back. */
  to?: Date;
}

/**
 * The stretch in progress, or failing that the next. Undefined once a one-off pause is over; a yearly one always has a
 * next.
 */
export function currentPause(bill: Pick<Bill, "pause">, now: Date = new Date()): PauseStretch | undefined {
  const bounds = pauseBounds(bill.pause);
  if (!bounds) return undefined;
  const month = monthNumber(now);

  if (bounds.off) {
    const off = bounds.off;
    const isOff = (n: number) => n >= bounds.from && off[n % 12];
    // A run of months off in a row: back to where it began (not before `from`), on to where it ends.
    const stretch = (inside: number, state: PauseStretch["state"]): PauseStretch => {
      let first = inside;
      while (first - 1 >= bounds.from && isOff(first - 1) && inside - first < 11) first--;
      let last = inside;
      while (isOff(last + 1) && last - first < 11) last++;
      return { state, from: monthFromNumber(first), to: monthFromNumber(last) };
    };
    if (isOff(month)) return stretch(month, "paused");
    for (let next = Math.max(month + 1, bounds.from); next <= Math.max(month, bounds.from) + 12; next++) if (isOff(next)) return stretch(next, "upcoming");
    return undefined;
  }

  if (bounds.to === undefined) return { state: month >= bounds.from ? "ended" : "upcoming", from: monthFromNumber(bounds.from) };
  if (month > bounds.to) return undefined;
  return { state: month >= bounds.from ? "paused" : "upcoming", from: monthFromNumber(bounds.from), to: monthFromNumber(bounds.to) };
}

/** Off right now or not begun: paused, stopped for good, or starting in a later month, as opposed to merely coming up. */
export function isStoppedNow(bill: Charged, now: Date = new Date()): boolean {
  const state = currentPause(bill, now)?.state;
  return state === "paused" || state === "ended" || !!startsLater(bill, now);
}
