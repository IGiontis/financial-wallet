import { addMonths } from "date-fns";
import type { Bill, BillPayment, BillWithStatus } from "../../../shared/types/IndexTypes";
import { firestoreToDate, startOfDay } from "../../../shared/utils/dates";
import { getPeriodKey, getDeadline, billBorn, shiftPeriodStart, getPeriodStart, getPeriodDueDate } from "./periods";
import { paidSum, expectedAmount, unpaidParts } from "./payments";
import { getInstallmentCount, paymentsByInstallment, installmentDueDates, paidInstallments } from "./instalments";
import { billOverdue } from "./overdue";
import { isPausedOn } from "./pauses";

// Calendar months, not the bill's own period buckets: "Ιαν Φεβ Μαρ" reads at a glance, "Ιαν–Φεβ · Μαρ–Απρ" does not. Weekly
// bills don't fit: several of their periods land in one calendar month.

export type MonthChipStatus = "paid" | "paused" | "late" | "due" | "future" | "empty";

export interface MonthChip {
  key: string;
  start: Date;
  status: MonthChipStatus;
}

/** False for weekly bills — the one frequency a monthly strip can't represent. */
export const supportsMonthStrip = (bill: Pick<Bill, "frequency">) => bill.frequency !== "weekly";

/**
 * A short run of months around now; `before` and `after` count the months either side of the current one, always included.
 * "paid" means covered, not "a payment is filed under this month's key": a yearly subscription covers every month up to the
 * next.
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
    // "Due" is keyed to the period `nextDueDate` names, not to the current month, so every month the coming payment covers
    // reads that way. "Future" is money owed later; "empty" is a month before the bill existed, and costs nothing.
    status:
      cell.status === "paid"
        ? "paid"
        : cell.status === "paused"
          ? "paused"
          : cell.status === "overdue"
            ? // Past its deadline and unpaid: owed. Told apart from the one merely
              // coming up.
              "late"
            : cell.periodKey === nextDuePeriodKey
          ? "due"
          : cell.status === "future"
            ? "future"
            : "empty",
  }));
}

// Which months a bill is covered for, not which month a payment falls due in: a payment buys the stretch from its own due
// date to the next one, so October 2025 on a yearly bill covers through September 2026.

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
   * Set when one of the covering period's instalments lands in this month. `status` is whether the month is covered; this is
   * whether money changes hands in it.
   */
  installment?: MonthInstallment;
}

/**
 * Years to lay out: the bill's own, plus at least a couple behind (a subscription added this year may have been paid last
 * October), bounded so an old bill does not unroll a decade. Forward to next year, or to the last year paid ahead.
 */
export function billCoverageYears(bill: BillWithStatus, now: Date = new Date(), maxBack = 3, minBack = 2): number[] {
  const born = firestoreToDate(bill.anchorDate ?? bill.createdAt).getFullYear();
  const first = Math.max(Math.min(born, now.getFullYear() - minBack), now.getFullYear() - maxBack);
  const last = Math.max(now.getFullYear() + 1, ...bill.payments.map((p) => Number(p.periodKey.slice(0, 4))));

  return Array.from({ length: Math.max(last - first + 1, 1) }, (_, i) => first + i);
}

/**
 * Every month of `years`, each tagged with the period covering it: the most recent one whose due date has arrived by the
 * month's end, so a boundary month goes to the period starting in it. Weekly bills get nothing: several periods land in one
 * month.
 */
export function billCoverage(bill: BillWithStatus, years: number[], now: Date = new Date()): MonthCell[] {
  return coverageForMonths(bill, years.flatMap((year) => Array.from({ length: 12 }, (_, month) => ({ year, month }))), now);
}

/**
 * The coverage walk over whatever months are asked for, shared by the year calendar and the card's strip so they cannot
 * differ.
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

  // One period back, so a month at the start of the window is still covered by what was paid before it. `until`: when the
  // next one falls due, listed or not.
  const periods: { key: string; due: Date; until: Date }[] = [];
  // Nothing before the bill existed: colouring those months would invent a debt. Unless it was paid: a period with money
  // against it is a fact whatever its date.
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
