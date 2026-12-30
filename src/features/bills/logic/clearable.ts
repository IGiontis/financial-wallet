import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { getInstallmentCount } from "./instalments";
import { billOverdue } from "./overdue";
import { isPausedOn } from "./pauses";
import { expectedAmount } from "./payments";

/** One period a clearing can close: its key, the day it fell due, and what it was reckoned at. */
export interface ClearablePeriod {
  periodKey: string;
  date: Date;
  estimate: number;
  current: boolean;
}

/**
 * The periods a clearing can close, oldest first: everything overdue, and the current one too when still unpaid (a final
 * bill runs up to the day it is issued). Only for a bill paid in one go: instalments have no single period to close.
 */
export function clearablePeriods(bill: BillWithStatus, now: Date = new Date()): ClearablePeriod[] {
  if (getInstallmentCount(bill) > 1) return [];
  const overdue = billOverdue(bill, now).items.map((item) => ({ periodKey: item.periodKey, date: item.date, estimate: item.amount, current: item.periodKey === bill.currentPeriodKey }));
  const seen = new Set(overdue.map((p) => p.periodKey));
  const currentOwed = !bill.isPaidThisPeriod && !isPausedOn(bill, now) && !seen.has(bill.currentPeriodKey);
  const current = currentOwed ? [{ periodKey: bill.currentPeriodKey, date: bill.nextDueDate ?? now, estimate: expectedAmount(bill), current: true }] : [];
  return [...overdue, ...current];
}
