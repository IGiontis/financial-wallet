import { addDays } from "date-fns";
import type { Bill, BillPayment, BillWithStatus } from "../../../shared/types/IndexTypes";
import { firestoreToDate } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { getIntervalCount, getPeriodStart, shiftPeriodStart, getPeriodKey, getPeriodDueDate } from "./periods";
import { getInstallmentCount, paymentInstallment, installmentAmount, paymentsByInstallment, isPeriodSettled } from "./instalments";
import { isPausedOn } from "./pauses";

// Every frequency and interval as a per-month figure, so a €60 bill every 2 months totals alongside a €15 monthly one.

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

// Variable bills are stored with an estimate; recent actuals forecast far better. Undefined until something has been paid.

const AVERAGE_WINDOW = 6;

/**
 * What a whole period has cost, averaged over the most recent six. Per period, not per payment: ENFIA in three €200 parts
 * costs €600 a year. A period still being paid off is left out until its last part is in, or it would drag the average down
 * by what is still owed. Payments are taken in the order given, newest first.
 */
export function averagePaidAmount(payments: BillPayment[], bill: Pick<Bill, "installmentCount"> = {}): number | undefined {
  const count = getInstallmentCount(bill);
  const periods = new Map<string, { sum: number; parts: Set<number> }>();
  for (const p of payments) {
    // A clearing (`markBillCleared`) is one figure for several periods, read here as its share of each: 96 € for three months
    // averages 32 €. The 0-rows it covered stand for those other shares and are not counted again.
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
 * Cheapest and dearest of the recent payments. Undefined until there's history; `min === max` when there is one distinct
 * figure, which callers render as a single amount.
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
 * What a payment is worth to the period it is filed under. Many periods paid at once keep the whole amount on one row and 0
 * on the others: here each has its equal share, the odd cents on the row that carries the amount, so they add up to it
 * exactly. Any other payment, a clearing among them, is worth what it says.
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

/** A bill's payments as rows, newest first. Months paid together are one payment, and one row that names them all. */
export const billHistory = (bill: Pick<BillWithStatus, "payments">): BillPayment[] =>
  bill.payments.filter((p) => !(p.together && p.coveredBy)).sort((a, b) => firestoreToDate(b.paidDate).getTime() - firestoreToDate(a.paidDate).getTime());

/** What «Αναίρεση πληρωμής» takes back: the current period's most recent instalment, or the payment for many periods that settled it. */
export function paymentToUndo(bill: BillWithStatus): BillPayment | undefined {
  const latest = bill.payments.find((p) => p.periodKey === bill.currentPeriodKey) ?? bill.payment;
  return latest && mainPayment(latest, bill.payments);
}

export const paidSum = (some: BillPayment[], all: BillPayment[]) => round2(some.reduce((sum, p) => sum + periodPaidAmount(p, all), 0));

/**
 * What each part of `periodKey` still to pay asks for, by index. Together never more than the period still owes: a part
 * paid over the odds leaves less on the ones after it.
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

// A payment isn't tied to the period today falls in: it names the period it covers, and the user picks that when
// confirming.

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
 * The periods around now, each flagged with whether it is already settled: the menu behind "which one am I paying?". `back`
 * opens up the periods before this one, or a payment made last year could only be filed against this year's.
 */
export function getPeriodOptions(bill: Bill, payments: BillPayment[], now: Date = new Date(), count = 4, back = 0): PeriodOption[] {
  const currentStart = getPeriodStart(bill, now);
  const mine = payments.filter((p) => p.billId === bill.id);
  // Paid means settled, every instalment in: a year with one part paid must stay selectable, or its late parts could not be
  // paid.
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
 * The unbroken run of settled periods from the current one: how many, and where the last starts. 0 when this period is
 * unpaid, 2+ when paid ahead. A gap stops the count; a period in a pause is no gap, and is not counted either.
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

/**
 * What one whole period of the bill is expected to cost; the recent average for variable bills. The period's price, paid or
 * not: what is still owed is `outstandingAmount`, what the next deadline asks is `amountDueNext`.
 */
export const expectedAmount = (bill: BillWithStatus) => (bill.isVariableAmount ? (bill.averagePaidAmount ?? bill.amount) : bill.amount);

/** Everything paid against the current period — every instalment of it, not only the latest. */
export function paidThisPeriod(bill: BillWithStatus): number {
  return paidSum(bill.payments.filter((p) => p.periodKey === bill.currentPeriodKey), bill.payments);
}
