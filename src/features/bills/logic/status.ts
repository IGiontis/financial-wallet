import { addDays } from "date-fns";
import type { Bill, BillPayment, BillWithStatus } from "../../../shared/types/IndexTypes";
import { firestoreToDate } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { mainPayment, averagePaidAmount, paidRun, paidSum, paidAmountRange, monthlyEquivalent } from "./payments";
import { getCurrentPeriodKey, shiftPeriodStart, getPeriodDueDate, getNextDueDate, getDeadline, getPeriodStart } from "./periods";
import { getInstallmentCount, paidInstallments, installmentDueDates } from "./instalments";
import { chargedShare, chargedFrom, isPausedOn, firstUnpausedDue } from "./pauses";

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

  // With instalments the period is settled only once every part is in: short of that, the bill owes money.
  const installmentTotal = getInstallmentCount(bill);
  const settled = paidInstallments(bill, payments, currentPeriodKey);
  const installmentsPaid = settled.size;
  const isSettled = installmentsPaid >= installmentTotal;
  const nextInstallmentIndex = isSettled ? undefined : Array.from({ length: installmentTotal }, (_, i) => i).find((i) => !settled.has(i));

  // For variable bills, forecast from what has actually been paid rather than
  // the (necessarily rough) stored estimate.
  const average = averagePaidAmount(payments, bill);
  const forecastAmount = bill.isVariableAmount ? (average ?? bill.amount) : bill.amount;

  // The unbroken run of covered periods, so "next due" points past everything already settled.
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
 * An unpaid bill points at this period's payment, even once the day has gone: `getNextDueDate` rolls forward the moment the
 * date passes, and a subscription missed on the 10th would read as due in three weeks. The period bucket governs the
 * roll-over: once the month turns, this returns the new month's date.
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
 * Moves a bill's next payment past any pause it lands in. Last on purpose: the rules above decide which payment is next,
 * and only then is it asked whether that month is charged. One that never comes back has no next payment.
 */
function withPause(bill: Bill, status: BillWithStatus, now: Date): BillWithStatus {
  if (!bill.pause && !chargedFrom(bill)) return status;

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
