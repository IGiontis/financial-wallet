import { addDays, addMonths, addWeeks, addYears, differenceInCalendarMonths, differenceInCalendarWeeks, getISOWeek, getISOWeekYear, startOfWeek } from "date-fns";
import type { Bill, BillFrequency, BillPause, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate, parseISOMonth, startOfDay, daysBetween, toISODay, monthNumber } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";

// ─── Interval helpers ────────────────────────────────────────────────────────
// A bill repeats every `intervalCount` periods of `frequency` — e.g. water every
// 2 months, gym every 4, Netflix every 3. Buckets are anchored to the bill's
// anchorDate (falling back to createdAt) so "every 2 months" always lands on the
// same pair of months rather than drifting with the calendar.

export const getIntervalCount = (bill: Pick<Bill, "intervalCount">) => Math.max(1, Math.round(bill.intervalCount ?? 1));

// ─── Instalments ─────────────────────────────────────────────────────────────
// Some bills are payable in parts: a gym year of €360 taken as three monthly
// payments of €120. The period is unchanged — it is still one year of gym — so
// the total, the forecast and the coverage all stay period-shaped, and only the
// act of handing money over is divided.

export const getInstallmentCount = (bill: Pick<Bill, "installmentCount">) => Math.max(1, Math.round(bill.installmentCount ?? 1));

/** Months between instalments. 1 = monthly, 3 = quarterly, 6 = twice a year. */
export const getInstallmentInterval = (bill: Pick<Bill, "installmentIntervalMonths">) => Math.max(1, Math.round(bill.installmentIntervalMonths ?? 1));

/** Months in one period of the bill — what the instalments have to fit inside. */
export function periodMonths(bill: Pick<Bill, "frequency" | "intervalCount">): number {
  if (bill.frequency === "weekly") return 0;
  return getIntervalCount(bill) * (bill.frequency === "yearly" ? 12 : 1);
}

/**
 * Spacings that fit: `count` instalments every N months must not run past the
 * period they belong to, or the last one lands in the next period and the two
 * start fighting over the same month.
 */
export function installmentIntervalOptions(bill: Pick<Bill, "frequency" | "intervalCount" | "installmentCount">): number[] {
  const months = periodMonths(bill);
  const count = getInstallmentCount(bill);
  if (months === 0 || count < 2) return [1];

  return [1, 2, 3, 4, 6].filter((interval) => (count - 1) * interval < months);
}

/** A payment written before instalments existed settles the only one there was. */
export const paymentInstallment = (payment: Pick<BillPayment, "installmentIndex">) => payment.installmentIndex ?? 0;

/**
 * What instalment `index` costs out of `total`.
 *
 * Split evenly, with the last one carrying whatever the division left over, so
 * three parts of €100 come to €100 rather than to €99.99.
 */
export function installmentAmount(bill: Pick<Bill, "installmentCount">, total: number, index: number): number {
  const count = getInstallmentCount(bill);
  if (count === 1) return round2(total);

  const each = round2(total / count);
  return index >= count - 1 ? round2(total - each * (count - 1)) : each;
}

/**
 * When each instalment falls due: the period's own date, then a month later,
 * and so on.
 *
 * Spaced by `installmentIntervalMonths`: monthly by default, since that is the
 * usual arrangement, but insurance and the like are commonly taken every three
 * or six months and the plan has to be able to say so.
 */
export function installmentDueDates(bill: Pick<Bill, "installmentCount" | "installmentIntervalMonths">, periodDue: Date): Date[] {
  const step = getInstallmentInterval(bill);
  return Array.from({ length: getInstallmentCount(bill) }, (_, i) =>
    i === 0 ? periodDue : clampDayOfMonth(periodDue.getFullYear(), periodDue.getMonth() + i * step, periodDue.getDate()),
  );
}

/** Instalment indices settled for `periodKey`, of the parts the bill has now — see `paymentsByInstallment`. */
export function paidInstallments(bill: Pick<Bill, "installmentCount">, payments: BillPayment[], periodKey: string): Set<number> {
  return new Set(paymentsByInstallment(bill, payments, periodKey).keys());
}

/** True once every instalment of the period has been paid. */
export function isPeriodSettled(bill: Pick<Bill, "installmentCount">, payments: BillPayment[], periodKey: string): boolean {
  return paidInstallments(bill, payments, periodKey).size >= getInstallmentCount(bill);
}

/**
 * The payments against each instalment of `periodKey`, by index.
 *
 * An index past the last part — a payment filed while the bill was split into
 * more parts than it is now — counts against the last one. Money that was paid
 * must never read as missing, and for an ordinary bill this is exactly the old
 * rule: any payment for the period settles it.
 */
function paymentsByInstallment(bill: Pick<Bill, "installmentCount">, payments: BillPayment[], periodKey: string): Map<number, BillPayment[]> {
  const last = getInstallmentCount(bill) - 1;
  const parts = new Map<number, BillPayment[]>();
  for (const p of payments) {
    if (p.periodKey !== periodKey) continue;
    const index = Math.min(paymentInstallment(p), last);
    parts.set(index, [...(parts.get(index) ?? []), p]);
  }
  return parts;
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

// ─── Period keys ────────────────────────────────────────────────────────────
// A bill is "paid this period" when a payment exists for the key of the period
// the given date falls in. Keys are derived from the bucket start, so for
// interval = 1 they match the plain calendar keys used before intervals existed.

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

// ─── Next due date ──────────────────────────────────────────────────────────
// A soft hint for "roughly when I expect it". Undefined when the user left the
// due day blank.

/**
 * Due date of the period `date` falls in, whether or not it has already gone
 * past. `getNextDueDate` rolls forward once the day is behind us, which is
 * right for "when is it next due" but hides the payment that is late — or, for
 * a bill with grace, still perfectly payable.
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

// ─── Deadline ───────────────────────────────────────────────────────────────
// The due date is when a bill *lands*; the deadline is the last day the money
// has to be there. For most utilities those are weeks apart — electricity is
// issued and then payable for another few weeks — while a subscription has no
// gap at all: miss the day and it stops. Planning cash against the due date
// alone therefore either panics you early or catches you out late.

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
function clampDayOfMonth(year: number, month: number, day: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, lastDay));
}

// ─── Pauses ─────────────────────────────────────────────────────────────────
// A bill that is not charged for a while: the holiday house cut off for the
// winter, the flat that was left. Without somewhere to say so, the only choices
// were to keep a bill that went on reporting itself overdue every month nobody
// paid it, or to delete it and lose its history — and re-create it every summer.
//
// Everything below asks one question, `isPausedOn`, so the list, the forecast,
// the arrears, the calendar, the allocation and the planner cannot disagree
// about which months are owed. A paused month is a month the bill does not
// exist in; a payment made in one anyway is still a payment.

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
 * The pause as month numbers, or undefined when there is nothing usable.
 *
 * Unreadable data switches the pause off rather than on: a bill wrongly shown as
 * owed is visible and fixable, a bill wrongly hidden is a missed payment.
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

/** The first month a bill is charged, as a month number — see `Bill.startsOn`. */
function startMonth(bill: Pick<Bill, "startsOn">): number | undefined {
  const start = bill.startsOn ? parseISOMonth(bill.startsOn) : undefined;
  return start ? monthNumber(start) : undefined;
}

/** The month a bill starts in, when that is still ahead of `now`. */
export function startsLater(bill: Pick<Bill, "startsOn">, now: Date = new Date()): Date | undefined {
  const start = startMonth(bill);
  return start !== undefined && start > monthNumber(now) ? monthFromNumber(start) : undefined;
}

/**
 * True when the bill is not charged in the month `date` falls in.
 *
 * Nothing before `from` is ever paused — including on a yearly pause — so
 * setting one today cannot quietly erase a winter that was genuinely owed.
 *
 * A month before the bill starts (`startsOn`) is not charged either, and for
 * the same reason it is asked here: the list, the arrears, the forecast, the
 * calendar and the planner all ask this one question.
 */
export function isPausedOn(bill: Pick<Bill, "pause" | "startsOn">, date: Date): boolean {
  const month = monthNumber(date);
  const start = startMonth(bill);
  if (start !== undefined && month < start) return true;

  const bounds = pauseBounds(bill.pause);
  if (!bounds) return false;

  if (month < bounds.from) return false;
  if (bounds.off) return bounds.off[month % 12];
  return bounds.to === undefined || month <= bounds.to;
}

/** How far a pause is walked looking for the bill to come back — ten years of weekly bills. */
const MAX_PAUSE_WALK = 520;

/**
 * The first period due on or after `due` that is actually charged.
 *
 * Undefined when the bill never comes back. Walks by the bill's own periods
 * rather than by months, so a bill every two months resumes on its own cycle
 * and not on whichever month happens to follow the pause.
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
 * Share of the coming twelve months' payments that are actually charged, 0–1.
 *
 * What turns a pause into a monthly figure. The holiday house's €60 electricity,
 * off November to March, is charged seven months in twelve, so it costs €35 a
 * month across the year — the same reading already given to a €360 yearly gym as
 * €30 a month. A bill that has stopped for good comes out at nothing, and one
 * about to stop is charged for the months it has left.
 *
 * Counted in real payments, not in months: a bill every two months with one of
 * its six payments in the pause is five sixths, which a month count would get
 * wrong.
 */
export function chargedShare(bill: Bill, now: Date = new Date()): number {
  if (!pauseBounds(bill.pause) && startMonth(bill) === undefined) return 1;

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
 * The stretch that matters today: the one in progress, or failing that the next.
 *
 * Undefined once a one-off pause is over, which is when there is nothing left to
 * say about it. A yearly pause always has a next winter.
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

/**
 * Off right now or not begun: paused for the winter, stopped for good, or
 * starting in a later month — as opposed to merely coming up. Nothing is owed
 * on it this period, so the lists put it last and quiet, under «Σταματημένα»
 * or «Ξεκινούν αργότερα», instead of among the bills that want money.
 */
export function isStoppedNow(bill: Pick<Bill, "pause" | "startsOn">, now: Date = new Date()): boolean {
  const state = currentPause(bill, now)?.state;
  return state === "paused" || state === "ended" || !!startsLater(bill, now);
}

/**
 * Resting this period: off or not begun (`isStoppedNow`) AND owing nothing —
 * nothing overdue, and this period paid or charged nothing. Only these leave
 * «Ακόμα να πληρωθούν» for «Σταματημένα» / «Ξεκινούν αργότερα».
 *
 * "Stopped now" alone is not enough: a quarterly bill paused for November whose
 * October–December period falls due on 10 December is off this month, yet that
 * period's due date is not paused and the full amount is still owed. It stays
 * among the bills to pay, and in their total.
 */
export function restingNow(bill: BillWithStatus, now: Date = new Date()): boolean {
  return isStoppedNow(bill, now) && billOverdue(bill, now).count === 0 && (bill.isPaidThisPeriod || bill.outstandingAmount === 0);
}

// ─── Monthly-equivalent cost ────────────────────────────────────────────────
// Normalizes every frequency AND interval to a per-month figure, so the overview
// can total a €60 bill every 2 months alongside a €15 monthly one.

export function monthlyEquivalent(bill: Bill, effectiveAmount?: number): number {
  const interval = getIntervalCount(bill);
  const amount = effectiveAmount ?? bill.amount;
  switch (bill.frequency) {
    case "monthly":
      return amount / interval;
    case "weekly":
      return (amount * 52) / 12 / interval;
    case "yearly":
      return amount / 12 / interval;
  }
}

// ─── Average of real payments ────────────────────────────────────────────────
// Variable bills (electricity, water) are stored with an estimate, so recent
// actuals give a far better forecast. Undefined until something has been paid.

const AVERAGE_WINDOW = 6;

/**
 * What a whole period has cost, averaged over the most recent six.
 *
 * Per period, not per payment. ENFIA taken as three €200 instalments costs €600
 * a year, and averaging the payments said €200 — a third of the year — which
 * then became the forecast, the monthly figure (€16.67 instead of €50) and the
 * total the planner split into instalments. For a bill paid in one go the two
 * readings are the same thing.
 *
 * A period still being paid off is left out until its last part is in: €200 of
 * a €600 year is what has been paid so far, not what the year costs, and
 * counting it would drag the average down by exactly the amount still owed.
 * Payments are taken in the order given, newest first, as everywhere else.
 */
export function averagePaidAmount(payments: BillPayment[], bill: Pick<Bill, "installmentCount"> = {}): number | undefined {
  const count = getInstallmentCount(bill);
  const periods = new Map<string, { sum: number; parts: Set<number> }>();
  for (const p of payments) {
    // A clearing (`markBillCleared`) is one figure for several periods: read
    // here as its share of each, so 96 € for three months averages 32 €, not
    // one 96 € month beside two of nothing. The 0-rows it covered stand for
    // those other shares and are not counted again (owner, 2026-11-26).
    if (p.coveredBy) continue;
    const period = periods.get(p.periodKey) ?? { sum: 0, parts: new Set<number>() };
    period.sum += perPeriodShare(p);
    period.parts.add(paymentInstallment(p));
    periods.set(p.periodKey, period);
    for (let i = 0; i < (p.covers?.length ?? 0); i++) periods.set(`${p.periodKey}#covered${i}`, { sum: perPeriodShare(p), parts: new Set(Array.from({ length: count }, (_, k) => k)) });
  }

  const recent = [...periods.values()].filter((period) => period.parts.size >= count).slice(0, AVERAGE_WINDOW);
  if (recent.length === 0) return undefined;
  return recent.reduce((sum, period) => sum + period.sum, 0) / recent.length;
}

/**
 * Cheapest and dearest of the recent payments — answers "what do I usually pay?"
 * better than an average alone for a bill that swings (€80 in spring, €122 in
 * winter). Undefined until there's history; `min === max` once there is only
 * one distinct figure, which callers render as a single amount.
 */
export function paidAmountRange(payments: BillPayment[]): { min: number; max: number } | undefined {
  // The same reading as the average: a clearing by its share of a period, the
  // 0-rows it covered not at all — «usually 0–96 €» would say nothing true.
  const real = payments.filter((p) => !p.coveredBy);
  if (real.length === 0) return undefined;
  const recent = real.slice(0, AVERAGE_WINDOW).map(perPeriodShare);
  return { min: Math.min(...recent), max: Math.max(...recent) };
}

/** What one period cost: the payment itself, or a clearing's equal share of the periods it settled (rounded to the cent). */
export function perPeriodShare(p: Pick<BillPayment, "amount" | "covers">): number {
  const periods = 1 + (p.covers?.length ?? 0);
  return round2(p.amount / periods);
}

/**
 * What a payment is worth to the period it is filed under. Many periods paid at once keep the whole amount on one
 * row and 0 on the others: here each has its equal share, the odd cents on the row that carries the amount, so the
 * shares add up to it exactly. Any other payment, a clearing among them, is worth what it says.
 */
export function periodPaidAmount(p: BillPayment, payments: BillPayment[]): number {
  if (!p.together) return p.amount;
  const main = mainPayment(p, payments);
  const count = 1 + (main.covers?.length ?? 0);
  return installmentAmount({ installmentCount: count }, main.amount, p.coveredBy ? 0 : count - 1);
}

/** The payment that holds the money: the one a covered row points at, else the payment itself. */
export function mainPayment(p: BillPayment, payments: BillPayment[]): BillPayment {
  return (p.coveredBy && payments.find((other) => other.id === p.coveredBy)) || p;
}

/** What «Αναίρεση πληρωμής» takes back: the current period's most recent instalment, or the payment for many periods that settled it. */
export function paymentToUndo(bill: BillWithStatus): BillPayment | undefined {
  const latest = bill.payments.find((p) => p.periodKey === bill.currentPeriodKey) ?? bill.payment;
  return latest && mainPayment(latest, bill.payments);
}

const paidSum = (some: BillPayment[], all: BillPayment[]) => round2(some.reduce((sum, p) => sum + periodPaidAmount(p, all), 0));

/**
 * What each part of `periodKey` still to pay asks for, by index. Together never more than the period still owes: a
 * part paid over the odds leaves less to find on the ones after it.
 */
export function unpaidParts(bill: Pick<Bill, "installmentCount">, payments: BillPayment[], periodKey: string, total: number): Map<number, number> {
  const paid = paymentsByInstallment(bill, payments, periodKey);
  let left = round2(Math.max(total - paidSum([...paid.values()].flat(), payments), 0));
  const parts = new Map<number, number>();
  for (let index = 0; index < getInstallmentCount(bill); index++) {
    if (paid.has(index)) continue;
    const amount = round2(Math.min(installmentAmount(bill, total, index), left));
    left = round2(left - amount);
    parts.set(index, amount);
  }
  return parts;
}

// ─── Paying ahead ───────────────────────────────────────────────────────────
// Sometimes the money is there now and the bill isn't due for weeks — rent
// settled while you still have the cash, a subscription cleared before a trip.
// A payment therefore isn't tied to "whatever period today falls in": it names
// the period it covers, and the user picks that period when they confirm.

export interface PeriodOption {
  /** The key a payment for this period is stored under. */
  key: string;
  /** First day of the period bucket. */
  start: Date;
  /** Last day the bucket covers — differs from `start` when interval > 1. */
  end: Date;
  dueDate?: Date;
  isPaid: boolean;
  /** Not charged: the bill is in a pause then, or has not started (`isPausedOn`). */
  isPaused: boolean;
  /** 0 = the period we're in now, 1 = the one after it, … */
  offset: number;
}

/**
 * The periods around now, each flagged with whether it has already been settled
 * — the menu behind "which one am I paying?".
 *
 * `back` opens up the periods *before* this one. Without it the list started at
 * the current period, so a payment made last year could only be filed against
 * this one: a yearly bill settled in October 2025 was recorded as covering
 * 2026, and duly announced its next payment for 2027. Back-filling a payment
 * you actually made is ordinary bookkeeping, and the menu has to allow it.
 */
export function getPeriodOptions(bill: Bill, payments: BillPayment[], now: Date = new Date(), count = 4, back = 0): PeriodOption[] {
  const currentStart = getPeriodStart(bill, now);
  const mine = payments.filter((p) => p.billId === bill.id);
  // Paid means settled — every instalment in. A gym year with one part paid
  // used to read "already paid" and could not be chosen, so its late parts
  // could not be paid from the form at all.
  const paidKeys = new Set(mine.filter((p) => isPeriodSettled(bill, mine, p.periodKey)).map((p) => p.periodKey));
  const earliest = -Math.max(0, back);

  return Array.from({ length: Math.max(1, count) + Math.max(0, back) }, (_, i) => {
    const offset = earliest + i;
    const start = shiftPeriodStart(bill, currentStart, offset);
    const nextStart = shiftPeriodStart(bill, start, 1);
    const end = addDays(nextStart, -1);
    const key = getPeriodKey(bill, start);
    const dueDate = getPeriodDueDate(bill, start);
    return { key, start, end, dueDate, isPaid: paidKeys.has(key), isPaused: isPausedOn(bill, dueDate ?? start), offset };
  });
}

/**
 * The unbroken run of settled periods starting at the current one: how many, and
 * where the last of them starts. 0 when this period is unpaid, 1 for the ordinary
 * "paid up to date", 2+ once the user has paid ahead. A gap stops the count: a
 * covered March means nothing while February is still outstanding. A period in a
 * pause is no gap — nothing is asked for it — and is not counted either.
 */
export function paidRun(bill: Bill, payments: BillPayment[], now: Date = new Date()): { count: number; lastStart?: Date } {
  // A period part-paid in instalments is not covered: money is still owed on
  // it, so the run of settled periods stops there.
  const mine = payments.filter((p) => p.billId === bill.id);
  const currentStart = getPeriodStart(bill, now);
  // Keys of one bill sort by date; past the last one paid there is nothing to find, however long the pause.
  const furthest = mine.reduce((last, p) => (p.periodKey > last ? p.periodKey : last), "");

  let count = 0;
  let lastStart: Date | undefined;
  for (let step = 0; ; step++) {
    const start = shiftPeriodStart(bill, currentStart, step);
    const key = getPeriodKey(bill, start);
    if (key > furthest) break;
    if (isPeriodSettled(bill, mine, key)) {
      count++;
      lastStart = start;
    } else if (!isPausedOn(bill, getPeriodDueDate(bill, start) ?? start)) break;
  }
  return { count, lastStart };
}

// ─── Status ─────────────────────────────────────────────────────────────────

function computeStatusInternal(bill: Bill, allPayments: BillPayment[], now: Date = new Date()): BillWithStatus {
  const mine = allPayments.filter((p) => p.billId === bill.id);
  // A covered row has no day of its own: it follows its payment, whose date alone is ever corrected. And it comes
  // after it, so the newest row is the one with the money.
  const payments = mine
    .map((p) => (p.coveredBy ? { ...p, paidDate: mainPayment(p, mine).paidDate } : p))
    .sort((a, b) => firestoreToDate(b.paidDate).getTime() - firestoreToDate(a.paidDate).getTime() || Number(!!a.coveredBy) - Number(!!b.coveredBy));

  const currentPeriodKey = getCurrentPeriodKey(bill, now);
  const periodPayments = payments.filter((p) => p.periodKey === currentPeriodKey);
  const payment = periodPayments[0];

  // With instalments the period is settled only once every part is in. Anything
  // short of that leaves the bill owing money, which is what the rest of the
  // app has to keep being told.
  const installmentTotal = getInstallmentCount(bill);
  const settled = paidInstallments(bill, payments, currentPeriodKey);
  const installmentsPaid = settled.size;
  const isSettled = installmentsPaid >= installmentTotal;
  const nextInstallmentIndex = isSettled ? undefined : Array.from({ length: installmentTotal }, (_, i) => i).find((i) => !settled.has(i));

  // For variable bills, forecast from what has actually been paid rather than
  // the (necessarily rough) stored estimate.
  const average = averagePaidAmount(payments, bill);
  const forecastAmount = bill.isVariableAmount ? (average ?? bill.amount) : bill.amount;

  // Paying ahead: count the unbroken run of covered periods starting here, so
  // "next due" points past everything already settled rather than at a month
  // the user has a receipt for.
  const run = paidRun(bill, payments, now);
  const ahead = run.count - (isSettled ? 1 : 0);
  const afterRun = run.lastStart && shiftPeriodStart(bill, run.lastStart, 1);
  const rolled = ahead > 0 && afterRun ? getPeriodDueDate(bill, afterRun) : getNextDueDate(bill, now, isSettled);

  // Part-paid: the date that matters is the next instalment's, not the next
  // period's — the money is owed this month, not next year.
  const periodDue = getPeriodDueDate(bill, now);
  const nextDueDate =
    nextInstallmentIndex !== undefined && nextInstallmentIndex > 0 && periodDue ? installmentDueDates(bill, periodDue)[nextInstallmentIndex] : rolled;

  const periodTotal = bill.isVariableAmount ? forecastAmount : bill.amount;
  const paidSoFar = paidSum(periodPayments, payments);

  return {
    ...bill,
    currentPeriodKey,
    isPaidThisPeriod: isSettled,
    paidAheadCount: ahead,
    paidThrough: ahead > 0 && afterRun ? addDays(afterRun, -1) : undefined,
    payment,
    payments,
    installmentTotal,
    installmentsPaid,
    nextInstallmentIndex,
    outstandingAmount: round2(Math.max(periodTotal - paidSoFar, 0)),
    averagePaidAmount: average,
    paidAmountRange: paidAmountRange(payments),
    lastPaidDate: payments[0] ? firestoreToDate(payments[0].paidDate) : undefined,
    nextDueDate,
    deadline: getDeadline(bill, nextDueDate),
    // Spread across the months actually charged — see `chargedShare`.
    monthlyEquivalent: monthlyEquivalent(bill, forecastAmount) * chargedShare(bill, now),
  };
}

/**
 * A bill with a grace period is not "next due" the moment its due date passes —
 * it is still payable, and only rolls to the following period once the grace
 * has run out too. Recomputing with `skipCurrentPeriod` forced off keeps an
 * unpaid electricity bill visible for the whole window it can still be paid in.
 */
/**
 * An unpaid bill points at *this* period's payment, even once the day has gone.
 *
 * `getNextDueDate` rolls forward the moment the date passes, which is right for
 * "when does it come round again" but wrong for an outstanding bill: a
 * subscription missed on the 10th would quietly re-advertise itself as due in
 * three weeks, so nothing on the screen ever said you owed it. The period
 * bucket still governs the roll-over — once the month turns, this returns the
 * new month's date on its own.
 */
export function computeBillStatus(bill: Bill, allPayments: BillPayment[], now: Date = new Date()): BillWithStatus {
  const status = computeStatusInternal(bill, allPayments, now);
  // Paid ahead with this period in a pause: the date is already the one after the paid ones.
  if (status.isPaidThisPeriod || status.paidAheadCount > 0) return withPause(bill, status, now);

  const periodDue = getPeriodDueDate(bill, now);
  if (!periodDue) return withPause(bill, status, now);

  // Which instalment of it, though: pinning a part-paid bill back to the first
  // one would re-advertise a payment already made and hide the one actually owed.
  const target = installmentDueDates(bill, periodDue)[status.nextInstallmentIndex ?? 0] ?? periodDue;

  return withPause(bill, { ...status, nextDueDate: target, deadline: getDeadline(bill, target) }, now);
}

/**
 * Moves a bill's next payment past any pause it lands in.
 *
 * Last of everything on purpose: the rules above decide which payment is next —
 * this one owed, a part-paid instalment, the period after one paid ahead — and
 * only then is it asked whether that month is charged at all. A paused bill then
 * reads as due on the day it comes back, which is both true and what keeps it
 * off the badge until then; one that never comes back has no next payment.
 */
function withPause(bill: Bill, status: BillWithStatus, now: Date): BillWithStatus {
  if (!bill.pause && !bill.startsOn) return status;

  const currentDue = getPeriodDueDate(bill, now) ?? getPeriodStart(bill, now);
  const currentPaused = !status.isPaidThisPeriod && isPausedOn(bill, currentDue);
  const owed = currentPaused ? { ...status, outstandingAmount: 0 } : status;

  // A bill with no due day has no next date to move, paused or not.
  const next = status.nextDueDate;
  if (!next) return owed;

  // Tested against the period the date belongs to: an instalment is charged or
  // not along with the rest of its period.
  const periodOfNext = getPeriodDueDate(bill, next) ?? next;
  if (!isPausedOn(bill, periodOfNext)) return owed;

  const resumes = firstUnpausedDue(bill, periodOfNext);
  return { ...owed, nextDueDate: resumes, deadline: getDeadline(bill, resumes) };
}

// ─── Grouping by urgency ────────────────────────────────────────────────────
// The list is split into overdue / upcoming / paid so the things that need
// attention sit at the top instead of being buried in one flat list.

export type BillGroup = "overdue" | "upcoming" | "paid";

/** Whole days until the next due date. Negative = that many days late. */
export function daysUntilDue(bill: BillWithStatus, now: Date = new Date()): number | undefined {
  if (!bill.nextDueDate) return undefined;
  return daysBetween(now, bill.nextDueDate);
}

/**
 * Which section a bill sits in — read off `billUrgency`, so the late section
 * and the late colour are one rule. Anything overdue is "overdue", this
 * period paid or not: a bill a period behind is behind. No due date set means
 * it can't be late, so it is upcoming.
 */
export function getBillGroup(bill: BillWithStatus, now: Date = new Date()): BillGroup {
  const urgency = billUrgency(bill, now);
  return urgency === "late" ? "overdue" : urgency === "paid" ? "paid" : "upcoming";
}

// ─── Urgency ────────────────────────────────────────────────────────────────

/** Whole calendar days from today to `date`. Negative once it has gone. */
function wholeDaysUntil(date: Date, now: Date): number {
  return daysBetween(now, date);
}

/**
 * The earliest deadline still unmet: the oldest overdue payment's, or failing
 * that this period's own.
 *
 * The bill's `deadline` field only knows the period it is in, so for water with
 * July still unpaid it named 30 October — a date that is fine — while the money
 * has been late since 30 July.
 */
export function earliestDeadline(bill: BillWithStatus, now: Date = new Date()): Date | undefined {
  return billOverdue(bill, now).oldestDeadline ?? bill.deadline;
}

/**
 * Whole days until the money must actually be there. Negative = truly late,
 * counted from the oldest payment still owed.
 */
export function daysUntilDeadline(bill: BillWithStatus, now: Date = new Date()): number | undefined {
  const deadline = earliestDeadline(bill, now);
  return deadline ? wholeDaysUntil(deadline, now) : undefined;
}

/**
 * Inside its grace window: the day has passed but it can still be paid.
 *
 * About this period's payment alone — its own due date against its own
 * deadline — whatever earlier ones are still owed.
 */
export function isInGracePeriod(bill: BillWithStatus, now: Date = new Date()): boolean {
  if (bill.isPaidThisPeriod || isHardDeadline(bill)) return false;
  const toDue = daysUntilDue(bill, now);
  const toDeadline = bill.deadline ? wholeDaysUntil(bill.deadline, now) : undefined;
  return toDue !== undefined && toDeadline !== undefined && toDue < 0 && toDeadline >= 0;
}

export type BillUrgency = "paid" | "late" | "soon" | "later";

/** Within this many days of the deadline a bill counts as needing attention. */
export const URGENT_DAYS = 7;

/**
 * One four-way answer to "where does this stand?", measured against the
 * deadline rather than the due date — an electricity bill three days past its
 * due date with three weeks of grace left is not in trouble, and shouldn't be
 * coloured as if it were.
 *
 * Late means anything overdue (`billOverdue`), from this period or an earlier
 * one, and it comes before "paid": October settled does not make July any less
 * owed. With nothing overdue, this period's own deadline is the only one left —
 * which, since nothing is overdue, has not gone.
 */
export function billUrgency(bill: BillWithStatus, now: Date = new Date()): BillUrgency {
  if (billOverdue(bill, now).count > 0) return "late";
  if (bill.isPaidThisPeriod) return "paid";
  if (!bill.deadline) return "later";
  return wholeDaysUntil(bill.deadline, now) <= URGENT_DAYS ? "soon" : "later";
}

/**
 * What a bill asks today: late, or due within the week. A paid one asks again when its next payment is that close —
 * not one paid every week, which would never leave. The popup looks ahead by its own reach (`billAlerts`).
 */
export function billAsks(bill: BillWithStatus, now: Date = new Date()): "late" | "soon" | undefined {
  if (!bill.isActive) return undefined;
  const urgency = billUrgency(bill, now);
  if (urgency === "late" || urgency === "soon") return urgency;
  if (urgency !== "paid" || !bill.deadline || (bill.frequency === "weekly" && getIntervalCount(bill) === 1)) return undefined;
  return wholeDaysUntil(bill.deadline, now) <= URGENT_DAYS ? "soon" : undefined;
}

/**
 * How many bills are actually asking to be paid — the figure on the nav badge.
 *
 * Late and due-within-the-week only. A badge that counted every unpaid bill
 * would show a number permanently, and a number that is always there is
 * furniture: it stops being read within a week. This one is absent most of the
 * time, which is what makes it worth looking at when it appears.
 *
 * Counted with `billAsks`, as «Θέλει εσένα» on the Overview is: the two always name the same bills.
 */
export function billsNeedingAttention(bills: BillWithStatus[], now: Date = new Date()): number {
  return bills.filter((bill) => billAsks(bill, now)).length;
}

// ─── Period progress ────────────────────────────────────────────────────────
// How far a bill has travelled from its last due date toward its next one —
// a continuous line that fills in a little more every day, rather than a
// binary paid/unpaid flag. Independent of payment status: a bill that was
// just paid still shows the countdown ticking down toward the next one.

/** Fraction (0–1) of the way from the previous due date to `nextDueDate`. */
export function periodProgress(bill: Pick<Bill, "frequency" | "intervalCount">, nextDueDate: Date | undefined, now: Date = new Date()): number | undefined {
  if (!nextDueDate) return undefined;
  const interval = getIntervalCount(bill);

  let previousDueDate: Date;
  switch (bill.frequency) {
    case "weekly":
      previousDueDate = addWeeks(nextDueDate, -interval);
      break;
    case "monthly":
      previousDueDate = addMonths(nextDueDate, -interval);
      break;
    case "yearly":
      previousDueDate = addYears(nextDueDate, -interval);
      break;
  }

  const cycleMs = nextDueDate.getTime() - previousDueDate.getTime();
  if (cycleMs <= 0) return undefined;
  const elapsedMs = now.getTime() - previousDueDate.getTime();
  return Math.min(1, Math.max(0, elapsedMs / cycleMs));
}

export interface GroupedBills {
  overdue: BillWithStatus[];
  upcoming: BillWithStatus[];
  paid: BillWithStatus[];
}

/** Splits bills into the three sections, each sorted by urgency. */
export function groupBills(bills: BillWithStatus[], now: Date = new Date()): GroupedBills {
  const groups: GroupedBills = { overdue: [], upcoming: [], paid: [] };

  for (const bill of bills) {
    groups[getBillGroup(bill, now)].push(bill);
  }

  // Most overdue first — counted from the oldest payment owed, so four periods
  // behind outranks one; soonest deadline first; most recently paid first.
  // Worked out once per bill rather than per comparison: each one walks the
  // bill's arrears.
  const days = new Map(bills.map((bill) => [bill, daysUntilDeadline(bill, now) ?? Number.MAX_SAFE_INTEGER]));
  const byDays = (a: BillWithStatus, b: BillWithStatus) => days.get(a)! - days.get(b)!;
  groups.overdue.sort(byDays);
  groups.upcoming.sort(byDays);
  groups.paid.sort((a, b) => (b.lastPaidDate?.getTime() ?? 0) - (a.lastPaidDate?.getTime() ?? 0));

  return groups;
}

/**
 * What one whole period of the bill is expected to cost — the recent average
 * for variable bills.
 *
 * The period's price, not what is owed on it and not what the next payment
 * is: for a gym year of €360 taken in three parts it is €360 whether nothing,
 * one part or all three have been paid. "What is still owed" is
 * `outstandingAmount`; "what has to be there by the next deadline" is
 * `amountDueNext`. Using this for either of those made every instalment bill
 * ask for its whole year at once.
 */
export const expectedAmount = (bill: BillWithStatus) => (bill.isVariableAmount ? (bill.averagePaidAmount ?? bill.amount) : bill.amount);

/**
 * What the bill needs from you by its next deadline.
 *
 * For most bills that is simply the period's amount. A bill paid in parts is
 * the exception the whole function exists for: the gym's €360 year in three
 * parts asks for €120 by the 5th of November, and the runway, the overview's
 * list and the late total were all asking for €360.
 *
 * Any earlier part already past its own deadline is owed along with it — two
 * missed instalments are two instalments late, and the runway's "now" has to be
 * able to pay both. Never more than the period still owes, so a part paid over
 * the odds is not asked for a second time.
 *
 * Settled, or switched off for now, the next payment opens a later period and
 * is that period's first part.
 */
export function amountDueNext(bill: BillWithStatus, now: Date = new Date()): number {
  const total = expectedAmount(bill);
  const periodDue = getPeriodDueDate(bill, now);
  if (bill.isPaidThisPeriod || isPausedOn(bill, periodDue ?? getPeriodStart(bill, now))) return installmentAmount(bill, total, 0);

  const next = bill.nextInstallmentIndex ?? 0;
  const today = startOfDay(now);
  const unpaid = unpaidParts(bill, bill.payments, bill.currentPeriodKey, total);
  // Without a due day nothing can be late, so it is only ever the next part.
  const parts = periodDue ? installmentDueDates(bill, periodDue) : [];
  const owed = parts.reduce((sum, date, index) => {
    if (index === next) return sum;
    const deadline = getDeadline(bill, date) ?? date;
    return deadline < today ? sum + (unpaid.get(index) ?? 0) : sum;
  }, unpaid.get(next) ?? installmentAmount(bill, total, next));

  return round2(Math.min(owed, bill.outstandingAmount));
}

/** Everything paid against the current period — every instalment of it, not only the latest. */
export function paidThisPeriod(bill: BillWithStatus): number {
  return paidSum(bill.payments.filter((p) => p.periodKey === bill.currentPeriodKey), bill.payments);
}

/**
 * What the unpaid bills still owe on the periods they are in — the figure on
 * the list's "still to pay" heading.
 *
 * Each bill at what is left of its period, so a part-paid year counts the parts
 * still to come and a bill switched off for now counts nothing: a stopped €40
 * and a paused €60 sitting beside a €15 Netflix made the heading say €115 while
 * the month and the late total both said €15. Bills switched off altogether are
 * left out, as they are everywhere else.
 *
 * The current periods only. Earlier periods still unpaid are the late total's
 * (`overdueBills`), and a current period that is itself late is in both — so
 * the two are read side by side, never added together.
 */
export function outstandingTotal(bills: BillWithStatus[]): number {
  return round2(bills.filter((bill) => bill.isActive && !bill.isPaidThisPeriod).reduce((sum, bill) => sum + bill.outstandingAmount, 0));
}

/**
 * The bills that are late, most late first, and what they come to.
 *
 * One function behind both the count on the page and the list that count opens,
 * so "3 late, €214" can never sit above a list of two, or a list that adds up
 * to something else. Stopped bills are left out for the same reason the count
 * always left them out: a bill that is switched off is not owed.
 *
 * Each bill counts everything overdue on it — `billOverdue`, the same figure
 * its row and the overview's list show. Water four periods behind is €240
 * late, not the €60 of the period it is in. A part-paid gym a month behind is
 * €120 late, not the €360 of its year, and not the €240 left on it either
 * while December's part is still weeks off.
 */
export function overdueBills(bills: BillWithStatus[], now: Date = new Date()): { bills: BillWithStatus[]; total: number } {
  const late = groupBills(
    bills.filter((bill) => bill.isActive),
    now,
  ).overdue;
  return { bills: late, total: round2(late.reduce((sum, bill) => sum + billOverdue(bill, now).total, 0)) };
}

// ─── Cash runway ────────────────────────────────────────────────────────────
// "How much do I need to have, and by when?" — the question a list of bills
// can't answer on its own. Each checkpoint is a real deadline date carrying a
// running total, so the answer is a date and a figure rather than a sum the
// user has to do in their head.

export interface CashCheckpoint {
  /** Last day the money has to be in place. */
  date: Date;
  bills: BillWithStatus[];
  /** Falling due on this date alone. */
  amount: number;
  /** Everything from today through this date. */
  cumulative: number;
  /** How many bills that running total covers. */
  cumulativeCount: number;
  /** How many of the cumulative set cannot be paid a day late. */
  strictCount: number;
  /** True when this checkpoint carries bills whose deadline has already gone. */
  overdue: boolean;
  /** What each bill brings to it — the rows its sheet lists, adding up to `amount`. */
  items: { bill: BillWithStatus; amount: number; overdue: boolean }[];
}

export function cashRunway(bills: BillWithStatus[], now: Date = new Date(), limit = 3): CashCheckpoint[] {
  const today = startOfDay(now);

  const byDate = new Map<string, CashCheckpoint>();
  const add = (date: Date, bill: BillWithStatus, amount: number, overdue: boolean) => {
    const entry = byDate.get(toISODay(date)) ?? { date, bills: [], amount: 0, cumulative: 0, cumulativeCount: 0, strictCount: 0, overdue: false, items: [] };
    if (!entry.bills.includes(bill)) entry.bills.push(bill);
    entry.items.push({ bill, amount, overdue });
    entry.amount = round2(entry.amount + amount);
    if (overdue) entry.overdue = true;
    byDate.set(toISODay(date), entry);
  };

  for (const bill of bills) {
    if (!bill.isActive) continue;

    // Everything overdue is needed *now*, not on a date that has been and gone
    // — so it collapses onto today's checkpoint, earlier periods included: the
    // water three months behind needs its €180 today as surely as this
    // month's. The same figure as the late tile.
    const overdue = billOverdue(bill, now);
    if (overdue.count > 0) add(today, bill, overdue.total, true);

    // Then this period's next payment, on its own deadline — one instalment of
    // a bill paid in parts, not the whole of its period. Only while that
    // deadline is still ahead: once it has gone, the payment is among the
    // overdue above, and adding it here would ask for it twice.
    const deadline = bill.deadline;
    if (!bill.isPaidThisPeriod && deadline && deadline >= today) {
      add(startOfDay(deadline), bill, amountDueNext(bill, now), false);
    }
  }

  const checkpoints = Array.from(byDate.values()).sort((a, b) => a.date.getTime() - b.date.getTime());

  // Counted as bills, not entries: water owing July now and October on the
  // 10th is one bill to deal with, not two.
  let running = 0;
  const counted = new Set<BillWithStatus>();
  for (const checkpoint of checkpoints) {
    running = round2(running + checkpoint.amount);
    checkpoint.bills.forEach((bill) => counted.add(bill));
    checkpoint.cumulative = running;
    checkpoint.cumulativeCount = counted.size;
    checkpoint.strictCount = [...counted].filter(isHardDeadline).length;
  }

  return checkpoints.slice(0, limit);
}

// ─── Sinking fund ───────────────────────────────────────────────────────────
// A bill that lands every few months is easy to forget until it arrives all at
// once. Treating each one as its own little savings pot answers the question
// "how much should I already have put aside for this?" — the figure is derived
// from how far through the cycle we are, so nothing has to be tracked by hand.

/** Below this many months apart, saving ahead isn't worth the screen space. */
const SINKING_FUND_MIN_MONTHS = 2;

export interface SinkingFund {
  /** What the next payment is expected to cost. */
  target: number;
  /** The payment being saved for. */
  dueDate: Date;
  /** Whole months from today until then. Zero once it lands this month. */
  monthsLeft: number;
  /**
   * What to set aside each month from now to have the whole of it by the due
   * date.
   *
   * Deliberately not the steady across-the-cycle rate: the app has no idea what
   * anyone has actually put by, so the only honest question it can answer is
   * "starting today, how much a month?". The steady rate is still shown, as the
   * bill's monthly equivalent, where it is a description of the bill rather than
   * a claim about savings.
   */
  perMonth: number;
  /** How far through the gap between payments we are, 0–1. Time, not money. */
  elapsed: number;
}

/**
 * Undefined when the bill recurs too often to be worth saving for, or when
 * there's no due date to work back from.
 */
/**
 * The next due date strictly ahead of today.
 *
 * `nextDueDate` on an unpaid bill points at the payment you currently owe, which
 * may already be behind us — right for the list, wrong for a savings target:
 * you save toward the payment still to come, not the one sitting on your desk.
 */
function forwardDueDate(bill: BillWithStatus, now: Date): Date | undefined {
  const due = bill.nextDueDate;
  if (!due || due >= startOfDay(now)) return due;

  const interval = getIntervalCount(bill);
  switch (bill.frequency) {
    case "weekly":
      return addWeeks(due, interval);
    case "monthly":
      return addMonths(due, interval);
    case "yearly":
      return addYears(due, interval);
  }
}

export function sinkingFund(bill: BillWithStatus, now: Date = new Date()): SinkingFund | undefined {
  if (monthsBetweenPayments(bill) < SINKING_FUND_MIN_MONTHS) return undefined;

  const dueDate = forwardDueDate(bill, now);
  const elapsed = periodProgress(bill, dueDate, now);
  if (!dueDate || elapsed === undefined) return undefined;

  // The payment being saved for, which for a bill paid in parts is one part: the
  // gym asks for €120 on the 5th, and saving €360 towards that date is saving
  // three times too fast. Once the date has gone and the target rolls a period
  // on, it is that same part of the next period.
  const rolled = !!bill.nextDueDate && bill.nextDueDate < startOfDay(now);
  const target = rolled ? installmentAmount(bill, expectedAmount(bill), bill.nextInstallmentIndex ?? 0) : amountDueNext(bill, now);
  // Whole months only: a bill due in eleven days wants the whole amount this
  // month, not eleven thirtieths of it.
  const monthsLeft = Math.max(differenceInCalendarMonths(dueDate, now), 0);

  return {
    target,
    dueDate,
    monthsLeft,
    perMonth: monthsLeft > 0 ? target / monthsLeft : target,
    elapsed,
  };
}

// ─── Period totals ──────────────────────────────────────────────────────────

export interface PeriodTotals {
  due: number; // still to pay
  paid: number; // already covered
  total: number; // due + paid
  paidPct: number; // 0–100
  unpaidCount: number;
  totalCount: number;
}

// ─── Next month's bill ──────────────────────────────────────────────────────
// "What is next month going to cost me?" — asked before the month arrives, so
// there is time to do something about the answer. Split fixed from variable
// because the two carry different confidence: rent is €500 and will be €500,
// while electricity is a guess built from what it has been.
//
// Real occurrences, not a monthly average: a quarterly bill landing in
// September belongs in September's figure in full, and doesn't quietly smear
// a third of itself across the two months either side.

/** Guards the period walk — far more than any real bill needs in one month. */
const MAX_PERIODS_PER_MONTH = 64;

/** One payment landing in the month — the line behind the total. */
export interface MonthForecastItem {
  bill: BillWithStatus;
  periodKey: string;
  /** When it lands: its due date, or the period's own start if none is set. */
  date: Date;
  amount: number;
  isPaid: boolean;
  isVariable: boolean;
  /**
   * Which instalment of the period this is, 0-based — what a payment for it
   * is filed under. Always 0 for a bill paid in one go.
   */
  installmentIndex?: number;
  /**
   * When the money actually left, for something already settled.
   *
   * Separate from `date` because the two genuinely differ: September's rent
   * paid on 29 August is September's obligation, discharged in August. A month
   * is a list of what it owes, so it is filed under September — but saying it
   * was paid *on* 1 September would be a fabrication.
   */
  paidDate?: Date;
}

export interface MonthForecast {
  monthStart: Date;
  /** Bills whose amount is known in advance. */
  fixed: number;
  /** Estimated from recent payments — the soft half of the total. */
  variable: number;
  /** fixed + variable: what is still to be paid. */
  total: number;
  /** Falls in the month but is already settled, so it sits outside `total`. */
  prepaid: number;
  fixedCount: number;
  variableCount: number;
  prepaidCount: number;
  /** Every occurrence making up the figures above, earliest first. */
  items: MonthForecastItem[];
}

/**
 * Every payment landing in the calendar month `monthOffset` months from now,
 * with anything already settled kept separately — pay September's rent in
 * August and September's figure drops accordingly, which is the entire reason
 * for paying early.
 */
export function monthForecast(bills: BillWithStatus[], now: Date = new Date(), monthOffset = 1): MonthForecast {
  const monthStart = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0, 23, 59, 59, 999);

  const items: MonthForecastItem[] = [];

  for (const bill of bills) {
    if (!bill.isActive) continue;
    const total = expectedAmount(bill);
    const born = billBorn(bill);

    // Anchored on the month being asked about rather than on today: a bucket
    // that opened last month can still fall due inside this one. And one bucket
    // further back, because instalments can run on past the end of their own
    // period — a gym year due in November and paid in three has its last part
    // in January, inside the next year's bucket.
    let start = shiftPeriodStart(bill, getPeriodStart(bill, monthStart), -1);
    for (let i = 0; i < MAX_PERIODS_PER_MONTH && start <= monthEnd; i++) {
      // A bill with no due day still lands somewhere — treat the period's own
      // start as the date it arrives, rather than dropping it from the total.
      const due = getPeriodDueDate(bill, start) ?? start;
      const periodKey = getPeriodKey(bill, start);
      // Asked of the period, not of each part: a paused period takes all of its
      // instalments with it, as it does in the planner.
      const paused = isPausedOn(bill, due);
      // Keyed by instalment and summed, not one payment per period: the gym's
      // October €120 used to stand for its whole year, which left November and
      // December at nothing.
      const paidParts = paymentsByInstallment(bill, bill.payments, periodKey);
      const unpaid = unpaidParts(bill, bill.payments, periodKey, total);

      // The look-back is for a period that really ran. One from before the bill
      // existed was never owed — unless something was paid for it, which is a fact.
      const beforeBill = i === 0 && start < born && paidParts.size === 0;

      // Each part on its own date. A bill paid in one go has one part, on the
      // period's due date, exactly as before.
      if (!beforeBill) installmentDueDates(bill, due).forEach((date, index) => {
        const paid = paidParts.get(index);
        // Not charged that month — unless it was paid anyway, which is a fact.
        // And nothing to ask for once the parts before it have covered the period.
        if (date < monthStart || date > monthEnd || (!paid && (paused || (total > 0 && !unpaid.get(index))))) return;
        items.push({
          bill,
          periodKey,
          date,
          installmentIndex: index,
          // A settled occurrence is worth what was actually paid; an unpaid one
          // can only be the expectation.
          amount: paid ? paidSum(paid, bill.payments) : (unpaid.get(index) ?? 0),
          isPaid: paid !== undefined,
          isVariable: !!bill.isVariableAmount,
          // Newest first, so the day the part was finished.
          paidDate: paid ? firestoreToDate(paid[0].paidDate) : undefined,
        });
      });

      start = shiftPeriodStart(bill, start, 1);
    }
  }

  items.sort((a, b) => a.date.getTime() - b.date.getTime() || a.bill.name.localeCompare(b.bill.name));

  const forecast: MonthForecast = { monthStart, fixed: 0, variable: 0, total: 0, prepaid: 0, fixedCount: 0, variableCount: 0, prepaidCount: 0, items };

  for (const item of items) {
    if (item.isPaid) {
      forecast.prepaid += item.amount;
      forecast.prepaidCount++;
    } else if (item.isVariable) {
      forecast.variable += item.amount;
      forecast.variableCount++;
    } else {
      forecast.fixed += item.amount;
      forecast.fixedCount++;
    }
  }

  forecast.total = forecast.fixed + forecast.variable;
  return forecast;
}

// ─── Arrears ────────────────────────────────────────────────────────────────
// Everything whose deadline has been and gone with no payment against it —
// this period's and every earlier one's alike.
//
// This is the app's one meaning of "overdue" (Ληξιπρόθεσμα). The list used to
// judge a bill by the period it is in and nothing else, and kept the earlier
// unpaid ones in a separate pile shown only inside next month's breakdown: a
// water bill three periods behind, whose current period was not due yet, sat
// on the list as a grey "unpaid", outside the late tile, the overview's list
// and the badge. "Unpaid" and "overdue" were two answers to one question.
// Now the tile, the card, the overview, the badge and the breakdown all read
// `billOverdue` below, which is this walk.

/**
 * How far back to look for unpaid periods. A year of monthly bills.
 *
 * Exported so the payment form reaches exactly as far: a period the late
 * figure counts has to be one a payment can be filed against, or the debt
 * could be seen and never cleared.
 */
export const MAX_ARREARS_LOOKBACK = 12;

/**
 * The walk behind `arrears` and `amountOwedNow`: every unpaid period — or, for
 * a bill paid in parts, every unpaid part — that has come round by today.
 *
 * `owedFrom` says when that is. "deadline" is the overdue rule: the deadline
 * has gone, so a bill inside its grace window is late in no meaningful sense
 * yet — it is still payable. "due" also takes in what has fallen due and can
 * still be paid in time: due today, or in its grace window. Both run the same
 * walk, so the second is always the first plus those, and nothing in it is
 * counted twice.
 *
 * Bounded by the bill's own start as well as the lookback: a bill created last
 * month cannot be six months in arrears, and walking past its anchor would
 * invent periods that never existed.
 */
function unpaidItems(bills: BillWithStatus[], now: Date, maxPeriodsBack: number, owedFrom: "deadline" | "due"): MonthForecastItem[] {
  const today = startOfDay(now);
  const items: MonthForecastItem[] = [];

  for (const bill of bills) {
    if (!bill.isActive) continue;
    // Without a due day nothing can be late — the rule the status, the badge
    // and the late total have always kept. Walking it anyway dated every
    // period at its first day, so an undated bill turned overdue on the 1st of
    // every month.
    if (getPeriodDueDate(bill, now) === undefined) continue;

    const total = expectedAmount(bill);
    const born = billBorn(bill);

    let start = getPeriodStart(bill, now);
    for (let i = 0; i <= maxPeriodsBack && start >= born; i++) {
      const periodKey = getPeriodKey(bill, start);
      const due = getPeriodDueDate(bill, start) ?? start;

      // A paused month was never owed, so it cannot be in arrears — and a
      // paused period takes every one of its instalments with it.
      if (!isPausedOn(bill, due)) {
        // Instalment by instalment: one part paid used to mark the whole period
        // paid, so a gym two instalments behind showed no arrears at all.
        const unpaid = unpaidParts(bill, bill.payments, periodKey, total);

        installmentDueDates(bill, due).forEach((date, index) => {
          const amount = unpaid.get(index) ?? 0;
          const deadline = getDeadline(bill, date) ?? date;
          const owed = owedFrom === "deadline" ? deadline < today : date <= today;
          if (owed && amount > 0) items.push({ bill, periodKey, date, installmentIndex: index, amount, isPaid: false, isVariable: !!bill.isVariableAmount });
        });
      }

      start = shiftPeriodStart(bill, start, -1);
    }
  }

  return items.sort((a, b) => a.date.getTime() - b.date.getTime() || a.bill.name.localeCompare(b.bill.name));
}

/**
 * Unpaid periods whose deadline has already passed, oldest first — or, for a
 * bill paid in parts, each unpaid part on its own date.
 *
 * The current period is in it as soon as its own deadline goes, alongside the
 * ones before it: overdue is overdue, whichever period it belongs to.
 */
export function arrears(bills: BillWithStatus[], now: Date = new Date(), maxPeriodsBack = MAX_ARREARS_LOOKBACK): MonthForecastItem[] {
  return unpaidItems(bills, now, maxPeriodsBack, "deadline");
}

/** What one bill has overdue — what its card, its row and the totals say about it. */
export interface BillOverdue {
  /** Every unpaid period or part past its deadline, oldest first. */
  items: MonthForecastItem[];
  count: number;
  /** What they come to. */
  total: number;
  /** The oldest one's due date — "unpaid since". */
  oldestDue?: Date;
  /** And its deadline — what "N days late" counts from. */
  oldestDeadline?: Date;
}

/**
 * Everything overdue on one bill — the definition every screen reads.
 *
 * Its arrears, nothing more: so the late tile's total, a bill's row in the late
 * list, the overview's amount and the badge all come off one walk and cannot
 * disagree. A bill paid for this period can still be overdue — water settled
 * for October with July still open is behind, and says so.
 *
 * One case the walk cannot see: a status whose own deadline has gone with
 * nothing to walk — built by hand without a due day or payments behind it, or
 * a bill switched off, which the walk skips because it is not owed. It is
 * still late on its own say-so, for the one payment it names, as it always
 * was; the totals leave switched-off bills out by themselves. For an active
 * bill read from the database the walk already holds that payment, and this
 * never adds a second.
 */
export function billOverdue(bill: BillWithStatus, now: Date = new Date()): BillOverdue {
  let items = arrears([bill], now);

  if (items.length === 0 && !bill.isPaidThisPeriod && bill.deadline && bill.deadline < startOfDay(now)) {
    items = [{ bill, periodKey: bill.currentPeriodKey, date: bill.nextDueDate ?? bill.deadline, installmentIndex: bill.nextInstallmentIndex ?? 0, amount: amountDueNext(bill, now), isPaid: false, isVariable: !!bill.isVariableAmount }];
  }

  const oldest = items[0];
  return {
    items,
    count: items.length,
    total: round2(items.reduce((sum, item) => sum + item.amount, 0)),
    oldestDue: oldest?.date,
    oldestDeadline: oldest ? getDeadline(bill, oldest.date) : undefined,
  };
}

/**
 * What a bill asks of you today: everything overdue, plus a payment that has
 * fallen due but is not late yet — due today, or inside its grace window.
 *
 * The figure on a late bill's line. Water three periods behind on the 5th, its
 * October not due until the 10th, owes €180 today — not €240, since October is
 * not owed yet, and not €60, the price of one period. Once the 10th has passed
 * October is overdue and in the €240 itself, so it is never added twice.
 */
export function amountOwedNow(bill: BillWithStatus, now: Date = new Date()): number {
  return round2(owedNowItems(bill, now).reduce((sum, item) => sum + item.amount, 0));
}

/** The payments `amountOwedNow` adds up, oldest first — what a late bill's row lists under its name. */
export function owedNowItems(bill: BillWithStatus, now: Date = new Date()): MonthForecastItem[] {
  const items = unpaidItems([bill], now, MAX_ARREARS_LOOKBACK, "due");
  // Empty when nothing is owed yet — or for a status the walk cannot see,
  // which `billOverdue` still holds to its own deadline.
  return items.length > 0 ? items : billOverdue(bill, now).items;
}

// ─── Yearly projection ──────────────────────────────────────────────────────

export interface CategoryCost {
  categoryId: string;
  label: string;
  yearlyAmount: number;
  percentage: number;
}

/**
 * Projected annual cost, split by category. Built from each bill's monthly
 * equivalent (which already accounts for interval and variable averages), so
 * quarterly and fortnightly bills are comparable.
 */
export function yearlyBreakdown(bills: BillWithStatus[], labelFor: (categoryId: string) => string): { total: number; categories: CategoryCost[] } {
  const active = bills.filter((b) => b.isActive);
  const total = active.reduce((s, b) => s + b.monthlyEquivalent * 12, 0);

  const byCategory = new Map<string, number>();
  for (const bill of active) {
    byCategory.set(bill.categoryId, (byCategory.get(bill.categoryId) ?? 0) + bill.monthlyEquivalent * 12);
  }

  const categories = Array.from(byCategory.entries())
    .map(([categoryId, yearlyAmount]) => ({
      categoryId,
      label: labelFor(categoryId),
      yearlyAmount,
      percentage: total > 0 ? (yearlyAmount / total) * 100 : 0,
    }))
    .sort((a, b) => b.yearlyAmount - a.yearlyAmount);

  return { total, categories };
}

// ─── Display helper ─────────────────────────────────────────────────────────
// Returns the i18n key + count for a bill's cadence, e.g. "every 2 months".

/** Roughly how many months pass between two payments. */
export function monthsBetweenPayments(bill: Pick<Bill, "frequency" | "intervalCount">): number {
  const interval = getIntervalCount(bill);
  switch (bill.frequency) {
    case "weekly":
      return (interval * 7) / 30.44; // average month length
    case "monthly":
      return interval;
    case "yearly":
      return interval * 12;
  }
}

/**
 * Colour token for a bill's cadence, forming a scale you can read at a glance:
 * the more often a bill recurs, the "hotter" its badge.
 *
 *   weekly-ish  → red      (hits you constantly)
 *   monthly     → blue     (the common case)
 *   2–3 months  → amber
 *   4–11 months → indigo
 *   yearly+     → green    (rare, easy to forget)
 *
 * Uses existing semantic tokens — no new palette.
 */
export function getFrequencyToken(bill: Pick<Bill, "frequency" | "intervalCount">): string {
  const months = monthsBetweenPayments(bill);
  if (months < 1) return "--color-expense";
  if (months < 2) return "--bs-primary";
  if (months < 4) return "--color-goal";
  if (months < 12) return "--color-invest";
  return "--color-income";
}

export function getFrequencyLabel(bill: Pick<Bill, "frequency" | "intervalCount">): { key: string; count: number } {
  const interval = getIntervalCount(bill);
  if (interval === 1) {
    const simple: Record<BillFrequency, string> = { weekly: "bills.weekly", monthly: "bills.monthly", yearly: "bills.yearly" };
    return { key: simple[bill.frequency], count: 1 };
  }
  const every: Record<BillFrequency, string> = { weekly: "bills.everyNWeeks", monthly: "bills.everyNMonths", yearly: "bills.everyNYears" };
  return { key: every[bill.frequency], count: interval };
}

/** A Bootstrap theme colour, used as its "-subtle" background and "-emphasis" text. */
export type CadenceTone = "primary" | "info" | "warning" | "secondary" | "success" | "dark";

/**
 * One colour per cadence, so the eye learns it: every month is always blue,
 * every year always green, and a bill that comes every three months stands out
 * among the monthly ones without reading a word.
 */
export function cadenceTone(bill: Pick<Bill, "frequency" | "intervalCount">): CadenceTone {
  const interval = getIntervalCount(bill);
  if (bill.frequency === "weekly") return "dark";
  if (bill.frequency === "yearly") return "success";
  if (interval === 1) return "primary";
  if (interval === 2) return "info";
  if (interval === 3) return "warning";
  return "secondary";
}

/**
 * Bills gathered by how often they come — every month together, every year
 * together — shortest cycle first. Order inside a group is kept as given, so
 * whatever sort the caller applied (by deadline, say) still holds.
 */
export function groupByCadence<T extends Pick<Bill, "frequency" | "intervalCount">>(bills: T[]): { key: string; bills: T[] }[] {
  const months = (bill: T) => {
    const interval = getIntervalCount(bill);
    return bill.frequency === "weekly" ? interval / 4 : bill.frequency === "yearly" ? interval * 12 : interval;
  };
  const groups = new Map<string, { key: string; span: number; bills: T[] }>();
  for (const bill of bills) {
    const key = `${bill.frequency}-${getIntervalCount(bill)}`;
    const group = groups.get(key) ?? { key, span: months(bill), bills: [] };
    group.bills.push(bill);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.span - b.span).map(({ key, bills }) => ({ key, bills }));
}

// ─── Month strip ────────────────────────────────────────────────────────────
// A second way to read the list: instead of one figure per bill, a run of
// calendar months, coloured in where a payment covers them. A bill every 2
// months paints two months solid per payment — the shape of the cadence
// becomes something you can see rather than something the subtitle states.
//
// Calendar months rather than the bill's own period buckets on purpose: "Ιαν
// Φεβ Μαρ" reads at a glance, "Ιαν–Φεβ · Μαρ–Απρ" does not. Weekly bills are
// the one frequency this doesn't fit — several of their periods land inside a
// single calendar month, so one chip can't stand for one period the way it can
// for everything monthly or slower.

export type MonthChipStatus = "paid" | "paused" | "late" | "due" | "future" | "empty";

export interface MonthChip {
  key: string;
  start: Date;
  status: MonthChipStatus;
}

/** False for weekly bills — the one frequency a monthly strip can't represent. */
export const supportsMonthStrip = (bill: Pick<Bill, "frequency">) => bill.frequency !== "weekly";

/**
 * A short run of months around now, coloured the same way the year calendar
 * colours them.
 *
 * `before` and `after` count whole calendar months either side of the current
 * one, which is always included — so the defaults draw 6 chips.
 *
 * Green means covered, not "a payment is filed under this month's key". A
 * yearly subscription paid last October covers every month up to the next
 * October, and the strip that showed those months blank was answering a
 * question nobody asked.
 */
export function billMonthStrip(bill: BillWithStatus, now: Date = new Date(), before = 3, after = 2): MonthChip[] {
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextDuePeriodKey = bill.nextDueDate ? getPeriodKey(bill, bill.nextDueDate) : undefined;

  const months = Array.from({ length: before + after + 1 }, (_, i) => {
    const start = addMonths(currentMonthStart, i - before);
    return { year: start.getFullYear(), month: start.getMonth() };
  });

  return coverageForMonths(bill, months, now).map((cell) => ({
    key: `${cell.year}-${cell.month}`,
    start: new Date(cell.year, cell.month, 1),
    // Four states to the calendar's five. "Due" stays keyed to the period
    // `nextDueDate` names rather than to the current month, so the payment
    // coming up reads as coming up however far off it is — and every month it
    // covers reads that way with it.
    //
    // "Future" is the one after that: money you will owe, but not yet. It has
    // to be told apart from "empty", which is a month before the bill existed
    // and costs nothing at all.
    status:
      cell.status === "paid"
        ? "paid"
        : cell.status === "paused"
          ? "paused"
          : cell.status === "overdue"
            ? // Past its deadline and unpaid: owed. Told apart from the one merely
              // coming up, which the card used to paint the same red.
              "late"
            : cell.periodKey === nextDuePeriodKey
          ? "due"
          : cell.status === "future"
            ? "future"
            : "empty",
  }));
}

// ─── This month ──────────────────────────────────────────────────────────────

/**
 * The summary-card figures, read off the same breakdown the card opens onto.
 *
 * Derived rather than computed separately on purpose: the card and its
 * breakdown are one tap apart, and two independent sums are two chances to
 * disagree.
 */
export function periodTotals(breakdown: MonthForecast): PeriodTotals {
  const due = breakdown.total;
  const paid = breakdown.prepaid;
  const total = due + paid;

  return {
    due,
    paid,
    total,
    paidPct: total > 0 ? (paid / total) * 100 : 0,
    unpaidCount: breakdown.fixedCount + breakdown.variableCount,
    totalCount: breakdown.items.length,
  };
}

// ─── Coverage, month by month ────────────────────────────────────────────────
// Which months a bill is actually covered for — the question a calendar of
// squares is really being asked.
//
// Not "which month does a payment fall due in": that lights up one square a
// year for an annual subscription and leaves the eleven months it paid for
// looking unpaid. A payment buys the stretch from its own due date to the next
// one, so October 2025 on a yearly bill covers through September 2026, and
// October 2026 opens the next stretch.

export type MonthCellStatus = "none" | "paid" | "partial" | "paused" | "overdue" | "due" | "future";

/** An instalment of the covering period falling due in this month. */
export interface MonthInstallment {
  /** 0-based. */
  index: number;
  count: number;
  dueDate: Date;
  /** What was paid for it, or what is asked for it; nothing in a paused period. */
  amount?: number;
  /** Its own: paid, late as the late list has it, or still ahead. Past its day with nothing owed, its period's. */
  status: MonthCellStatus;
}

export interface MonthCell {
  year: number;
  /** 0–11. */
  month: number;
  /** The period covering this month. */
  periodKey?: string;
  /** When that period falls due. */
  dueDate?: Date;
  /** The due date lands in this month, so the stretch begins here. */
  isPeriodStart: boolean;
  status: MonthCellStatus;
  /** The payment behind it: the instalment's own where one lands, else the period's latest. */
  payment?: BillPayment;
  /** What was paid for the period, all its instalments together, or what is expected. */
  amount?: number;
  /**
   * Set when one of the covering period's instalments lands in this month.
   *
   * Separate from `status`, because the two say different things: the colour is
   * whether the month is covered, and this is whether money changes hands in
   * it. A gym year paid in three keeps all twelve months green while only three
   * of them are ever payment months.
   */
  installment?: MonthInstallment;
}

/**
 * The first period a bill can be owed for: the later of where its periods start
 * counting and the day it was added. A bill added in August with its months
 * counted from January was not owed for February to July — those months were
 * simply not recorded, and treating them as unpaid invents a debt.
 */
export function billBorn(bill: BillWithStatus): Date {
  const anchored = getPeriodStart(bill, firestoreToDate(bill.anchorDate ?? bill.createdAt));
  const added = getPeriodStart(bill, firestoreToDate(bill.createdAt ?? bill.anchorDate));
  return added > anchored ? added : anchored;
}

/**
 * Years to lay out: the bill's own, plus at least a couple behind.
 *
 * Never just "since the bill was created": a subscription added this year may
 * well have been paid last October, and recording that is the whole reason the
 * calendar reaches backwards. Bounded at the far end so an old bill does not
 * unroll a decade of squares. Forward to next year, or to the last year paid ahead.
 */
export function billCoverageYears(bill: BillWithStatus, now: Date = new Date(), maxBack = 3, minBack = 2): number[] {
  const born = firestoreToDate(bill.anchorDate ?? bill.createdAt).getFullYear();
  const first = Math.max(Math.min(born, now.getFullYear() - minBack), now.getFullYear() - maxBack);
  const last = Math.max(now.getFullYear() + 1, ...bill.payments.map((p) => Number(p.periodKey.slice(0, 4))));

  return Array.from({ length: Math.max(last - first + 1, 1) }, (_, i) => first + i);
}

/**
 * Every month of `years`, each tagged with the period covering it.
 *
 * A month belongs to the most recent period whose due date has arrived by the
 * end of it. That puts a boundary month — October 2026, when the previous year
 * runs to the 4th — with the period starting in it rather than the one ending,
 * which is what "October is the payment month" means.
 *
 * Weekly bills get nothing: several periods land in one month, and a square
 * standing for a month cannot represent them.
 */
export function billCoverage(bill: BillWithStatus, years: number[], now: Date = new Date()): MonthCell[] {
  return coverageForMonths(bill, years.flatMap((year) => Array.from({ length: 12 }, (_, month) => ({ year, month }))), now);
}

/**
 * The coverage walk itself, over whatever months are asked for.
 *
 * Shared by the year calendar in the bill's own dialog and the short strip on
 * its card, because the two sit one tap apart and answering the same question
 * differently is how a screen loses your trust.
 */
export function coverageForMonths(bill: BillWithStatus, months: { year: number; month: number }[], now: Date = new Date()): MonthCell[] {
  const cells: MonthCell[] = months.map(({ year, month }) => ({ year, month, isPeriodStart: false, status: "none" as MonthCellStatus }));
  if (!supportsMonthStrip(bill) || cells.length === 0) return cells;

  const first = cells.reduce((earliest, c) => (c.year * 12 + c.month < earliest.year * 12 + earliest.month ? c : earliest));
  const last = cells.reduce((latest, c) => (c.year * 12 + c.month > latest.year * 12 + latest.month ? c : latest));

  const windowStart = new Date(first.year, first.month, 1);
  const windowEnd = new Date(last.year, last.month + 1, 0, 23, 59, 59, 999);
  const today = startOfDay(now);
  const endOfThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const paidKeys = new Set(bill.payments.map((p) => p.periodKey));
  const latest = (payments: BillPayment[]) =>
    payments.reduce<BillPayment | undefined>((last, p) => (!last || firestoreToDate(p.paidDate) >= firestoreToDate(last.paidDate) ? p : last), undefined);
  const sum = (payments: BillPayment[]) => paidSum(payments, bill.payments);
  // Measured against the deadline, not the due date: a bill inside its grace
  // window is late in no meaningful sense.
  const unpaidStatus = (due: Date, paused: boolean) =>
    paused ? "paused" : (getDeadline(bill, due) ?? due) < today ? "overdue" : due <= endOfThisMonth ? "due" : "future";

  // One period back, so a month at the very start of the window is still
  // covered by whatever was paid before it.
  // `until`: when the next one falls due, listed or not.
  const periods: { key: string; due: Date; until: Date }[] = [];
  // Nothing before the bill existed: a subscription started in August was not
  // quietly unpaid all spring, and colouring those months would invent a debt.
  //
  // Unless it was paid. Recording a payment you actually made before you got
  // round to adding the bill is the whole reason the calendar reaches back, and
  // a period with money against it is a fact whatever its date.
  const born = billBorn(bill);
  let start = shiftPeriodStart(bill, getPeriodStart(bill, windowStart), -1);

  for (let i = 0; i < 400; i++) {
    const due = getPeriodDueDate(bill, start) ?? start;
    if (due > windowEnd) break;

    const key = getPeriodKey(bill, start);
    const next = shiftPeriodStart(bill, start, 1);
    if (start >= born || paidKeys.has(key)) periods.push({ key, due, until: getPeriodDueDate(bill, next) ?? next });
    start = next;
  }

  // Where each instalment of each period falls, so a month can say both "this
  // is covered" and "this is when you hand something over".
  const installmentCount = getInstallmentCount(bill);
  const total = expectedAmount(bill);
  const byMonth = new Map<string, { periodKey: string; installment: MonthInstallment; payment?: BillPayment }>();
  const partKey = (periodKey: string, index = 0) => `${periodKey}#${index}`;
  const late = new Map(installmentCount > 1 ? billOverdue(bill, now).items.map((item) => [partKey(item.periodKey, item.installmentIndex), item.amount]) : []);

  for (const period of periods) {
    if (installmentCount === 1) break;
    const parts = paymentsByInstallment(bill, bill.payments, period.key);
    const unpaid = unpaidParts(bill, bill.payments, period.key, total);
    const paused = isPausedOn(bill, period.due);
    installmentDueDates(bill, period.due).forEach((dueDate, index) => {
      const payments = parts.get(index);
      const owed = late.get(partKey(period.key, index));
      byMonth.set(`${dueDate.getFullYear()}-${dueDate.getMonth()}`, {
        periodKey: period.key,
        installment: {
          index,
          count: installmentCount,
          dueDate,
          amount: payments ? sum(payments) : paused ? undefined : (owed ?? unpaid.get(index)),
          status: payments ? "paid" : owed !== undefined ? "overdue" : unpaidStatus(dueDate, paused),
        },
        payment: payments && latest(payments),
      });
    });
  }

  for (const cell of cells) {
    const monthEnd = new Date(cell.year, cell.month + 1, 0, 23, 59, 59, 999);
    const covering = periods.filter((p) => p.due <= monthEnd).pop();
    // A year paid for before the bill was added covers that year, not the unlisted ones after it.
    if (!covering || covering.until <= monthEnd) continue;

    const settledHere = paidInstallments(bill, bill.payments, covering.key);
    const payments = bill.payments.filter((p) => p.periodKey === covering.key);

    cell.periodKey = covering.key;
    cell.dueDate = covering.due;
    cell.isPeriodStart = covering.due.getFullYear() === cell.year && covering.due.getMonth() === cell.month;
    cell.payment = latest(payments);
    const paused = isPausedOn(bill, covering.due);
    // A paused month costs nothing, so it has no amount to show.
    cell.amount = payments.length > 0 ? sum(payments) : paused ? undefined : total;
    cell.status =
      settledHere.size >= installmentCount ? "paid" : settledHere.size > 0 ? "partial" : unpaidStatus(covering.due, paused);

    const here = byMonth.get(`${cell.year}-${cell.month}`);
    if (here?.periodKey === covering.key) {
      const { installment } = here;
      // Past its day, yet not in the late list: the period was paid in one go, or was never owed.
      const notOwed = installment.status === "overdue" && !late.has(partKey(covering.key, installment.index));
      cell.installment = notOwed ? { ...installment, status: cell.status, amount: cell.amount } : installment;
      cell.payment = here.payment;
    }
  }

  return cells;
}

// ─── How firm are these figures? ─────────────────────────────────────────────

/**
 * Whether a set of bills adds up to a figure that can be relied on.
 *
 * Two separate reasons a total is only close. A variable bill — electricity,
 * water — carries an estimate by design: the real figure arrives with the
 * charge. And a monthly figure covering anything that is not billed monthly is
 * a spread average: a €360 yearly gym is €30 a month in the sense that it is
 * nothing for eleven months and €360 once.
 *
 * Worth saying out loud rather than printing a total to the cent that was never
 * going to be exact.
 */
export function totalsAreApproximate(bills: Pick<Bill, "amount" | "isVariableAmount" | "frequency" | "intervalCount">[]): { monthly: boolean; yearly: boolean } {
  const variable = bills.some((bill) => bill.isVariableAmount);
  const spread = bills.some((bill) => bill.frequency !== "monthly" || getIntervalCount(bill) !== 1);

  return { monthly: variable || spread, yearly: variable };
}

// ─── What the bills leave behind ─────────────────────────────────────────────

export interface SalaryShare {
  /** What is left of the pay once the bills are covered. Negative means they overrun it. */
  left: number;
  /** Share of the pay the bills take, 0–100. Can exceed 100 when they overrun it. */
  takenPct: number;
  /** Share left over, 0–100. Floors at zero rather than reporting a negative share. */
  leftPct: number;
}

/**
 * What the monthly bills take out of the monthly pay, and what survives.
 *
 * The bills page could say what the bills cost and never say what that meant.
 * "€640 a month" answers nothing on its own; "€640 of €1,800 — 36%, leaving
 * €1,160" is the same figure with the only context that makes it a decision.
 */
export function salaryShare(salary: number, monthlyBills: number): SalaryShare | undefined {
  if (!Number.isFinite(salary) || salary <= 0) return undefined;

  const bills = Math.max(monthlyBills, 0);
  const takenPct = round2((bills / salary) * 100);

  return {
    left: round2(salary - bills),
    takenPct,
    leftPct: round2(Math.max(100 - takenPct, 0)),
  };
}

// ─── The year ahead ─────────────────────────────────────────────────────────
// Which months are the heavy ones.
//
// The page could say what a month costs on average and what it costs next
// month, and nothing about the shape of the year. That shape is most of what
// there is to plan around: the insurance and the road tax land in the same
// December, and the holiday house switches itself off for the winter. A figure
// spread evenly over twelve months hides both.
//
// Built entirely on `monthForecast`, one call per month, so a month here and the
// "next month" card are the same arithmetic asked twice rather than two sums
// that could drift.

export interface MonthAhead {
  /** First day of the month. */
  start: Date;
  /** Everything landing in it — including anything already settled. */
  total: number;
  /** How many payments make it up. */
  count: number;
  /** Of `total`, the part already paid. */
  paid: number;
}

/** How far ahead the year view looks. Twelve months, starting with this one. */
export const YEAR_AHEAD_MONTHS = 12;

export function yearAhead(bills: BillWithStatus[], now: Date = new Date(), months = YEAR_AHEAD_MONTHS): MonthAhead[] {
  return Array.from({ length: months }, (_, offset) => {
    const breakdown = monthForecast(bills, now, offset);
    const totals = periodTotals(breakdown);
    return { start: breakdown.monthStart, total: round2(totals.total), count: totals.totalCount, paid: round2(totals.paid) };
  });
}

// ─── Clearing bills ─────────────────────────────────────────────────────────

/** One period a clearing can close: its key, the day it fell due, and what it was reckoned at. */
export interface ClearablePeriod {
  periodKey: string;
  date: Date;
  estimate: number;
  current: boolean;
}

/**
 * The periods a clearing can close, oldest first: everything overdue, and the
 * current period too when it is still unpaid (a final bill usually runs up to
 * the day it is issued). Only for a bill paid in one go each period — a bill
 * split into instalments has no single «period» for one figure to close.
 */
export function clearablePeriods(bill: BillWithStatus, now: Date = new Date()): ClearablePeriod[] {
  if (getInstallmentCount(bill) > 1) return [];
  const overdue = billOverdue(bill, now).items.map((item) => ({ periodKey: item.periodKey, date: item.date, estimate: item.amount, current: item.periodKey === bill.currentPeriodKey }));
  const seen = new Set(overdue.map((p) => p.periodKey));
  const currentOwed = !bill.isPaidThisPeriod && !isPausedOn(bill, now) && !seen.has(bill.currentPeriodKey);
  const current = currentOwed ? [{ periodKey: bill.currentPeriodKey, date: bill.nextDueDate ?? now, estimate: expectedAmount(bill), current: true }] : [];
  return [...overdue, ...current];
}
