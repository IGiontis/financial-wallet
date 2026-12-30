import type { Bill, BillPayment } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { periodMonths, clampDayOfMonth } from "./periods";

// Some bills are payable in parts: a gym year of €360 as three payments of €120. The period is still one year, so the
// total, the forecast and the coverage stay period-shaped; only the handing over of money is divided.

export const getInstallmentCount = (bill: Pick<Bill, "installmentCount">) => Math.max(1, Math.round(bill.installmentCount ?? 1));

/** Months between instalments. 1 = monthly, 3 = quarterly, 6 = twice a year. */
export const getInstallmentInterval = (bill: Pick<Bill, "installmentIntervalMonths">) => Math.max(1, Math.round(bill.installmentIntervalMonths ?? 1));

/** Spacings that fit: the instalments must not run past the period they belong to, or the last lands in the next one. */
export function installmentIntervalOptions(bill: Pick<Bill, "frequency" | "intervalCount" | "installmentCount">): number[] {
  const months = periodMonths(bill);
  const count = getInstallmentCount(bill);
  if (months === 0 || count < 2) return [1];

  return [1, 2, 3, 4, 6].filter((interval) => (count - 1) * interval < months);
}

/** A payment written before instalments existed settles the only one there was. */
export const paymentInstallment = (payment: Pick<BillPayment, "installmentIndex">) => payment.installmentIndex ?? 0;

/**
 * What instalment `index` costs out of `total`: an even split, the last carrying what the division left over, so the parts
 * add up.
 */
export function installmentAmount(bill: Pick<Bill, "installmentCount">, total: number, index: number): number {
  const count = getInstallmentCount(bill);
  if (count === 1) return round2(total);

  const each = round2(total / count);
  return index >= count - 1 ? round2(total - each * (count - 1)) : each;
}

/**
 * When each instalment falls due: the period's own date, then every `installmentIntervalMonths` (monthly by default) after
 * it.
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
 * The payments against each instalment of `periodKey`, by index. An index past the last part (filed while the bill was
 * split into more) counts against the last one: money that was paid must never read as missing.
 */
export function paymentsByInstallment(bill: Pick<Bill, "installmentCount">, payments: BillPayment[], periodKey: string): Map<number, BillPayment[]> {
  const last = getInstallmentCount(bill) - 1;
  const parts = new Map<number, BillPayment[]>();
  for (const p of payments) {
    if (p.periodKey !== periodKey) continue;
    const index = Math.min(paymentInstallment(p), last);
    parts.set(index, [...(parts.get(index) ?? []), p]);
  }
  return parts;
}
