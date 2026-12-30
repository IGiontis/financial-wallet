import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { daysBetween } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { billOverdue } from "./overdue";
import { isHardDeadline, getIntervalCount } from "./periods";

export type BillGroup = "overdue" | "upcoming" | "paid";

/** Whole days until the next due date. Negative = that many days late. */
export function daysUntilDue(bill: BillWithStatus, now: Date = new Date()): number | undefined {
  if (!bill.nextDueDate) return undefined;
  return daysBetween(now, bill.nextDueDate);
}

/**
 * Which section a bill sits in, read off `billUrgency`, so the late section and the late colour are one rule. A bill a
 * period behind is overdue, this period paid or not; with no due date it can't be late, so it is upcoming.
 */
export function getBillGroup(bill: BillWithStatus, now: Date = new Date()): BillGroup {
  const urgency = billUrgency(bill, now);
  return urgency === "late" ? "overdue" : urgency === "paid" ? "paid" : "upcoming";
}

/** Whole calendar days from today to `date`. Negative once it has gone. */
function wholeDaysUntil(date: Date, now: Date): number {
  return daysBetween(now, date);
}

/**
 * The earliest deadline still unmet: the oldest overdue payment's, or failing that this period's own. The bill's `deadline`
 * only knows the period it is in.
 */
export function earliestDeadline(bill: BillWithStatus, now: Date = new Date()): Date | undefined {
  return billOverdue(bill, now).oldestDeadline ?? bill.deadline;
}

/** Whole days until the money must be there. Negative = late, counted from the oldest payment still owed. */
export function daysUntilDeadline(bill: BillWithStatus, now: Date = new Date()): number | undefined {
  const deadline = earliestDeadline(bill, now);
  return deadline ? wholeDaysUntil(deadline, now) : undefined;
}

/** Its due day has come, today or before, and it can still be paid in time. About this period's payment alone, whatever earlier ones are still owed. */
export function isInGracePeriod(bill: BillWithStatus, now: Date = new Date()): boolean {
  if (bill.isPaidThisPeriod || isHardDeadline(bill)) return false;
  const toDue = daysUntilDue(bill, now);
  const toDeadline = bill.deadline ? wholeDaysUntil(bill.deadline, now) : undefined;
  return toDue !== undefined && toDeadline !== undefined && toDue <= 0 && toDeadline >= 0;
}

export type BillUrgency = "paid" | "late" | "soon" | "later";

/** Within this many days of the deadline a bill counts as needing attention. */
export const URGENT_DAYS = 7;

/**
 * Where a bill stands, measured against the deadline, not the due date. Late means anything overdue (`billOverdue`), from
 * this period or an earlier one, and it comes before "paid": October settled does not make July any less owed.
 */
export function billUrgency(bill: BillWithStatus, now: Date = new Date()): BillUrgency {
  if (billOverdue(bill, now).count > 0) return "late";
  if (bill.isPaidThisPeriod) return "paid";
  if (!bill.deadline) return "later";
  return wholeDaysUntil(bill.deadline, now) <= URGENT_DAYS ? "soon" : "later";
}

/**
 * What a bill asks today: late, due within the week, or its day come and its grace days running. A paid one asks again when
 * its next payment is that close — not one paid every week, which would never leave. The popup looks ahead by its own reach
 * (`billAlerts`).
 */
export function billAsks(bill: BillWithStatus, now: Date = new Date()): "late" | "soon" | undefined {
  if (!bill.isActive) return undefined;
  const urgency = billUrgency(bill, now);
  if (urgency === "late" || urgency === "soon") return urgency;
  if (isInGracePeriod(bill, now)) return "soon";
  if (urgency !== "paid" || !bill.deadline || (bill.frequency === "weekly" && getIntervalCount(bill) === 1)) return undefined;
  return wholeDaysUntil(bill.deadline, now) <= URGENT_DAYS ? "soon" : undefined;
}

/**
 * The figure on the nav badge. Counted with `billAsks`, as «Θέλει εσένα» on the Overview is: the two always name the same bills.
 */
export function billsNeedingAttention(bills: BillWithStatus[], now: Date = new Date()): number {
  return bills.filter((bill) => billAsks(bill, now)).length;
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

  // Most overdue first, counted from the oldest payment owed; soonest deadline first; most recently paid first. Worked out
  // once per bill, not per comparison: each one walks the bill's arrears.
  const days = new Map(bills.map((bill) => [bill, daysUntilDeadline(bill, now) ?? Number.MAX_SAFE_INTEGER]));
  const byDays = (a: BillWithStatus, b: BillWithStatus) => days.get(a)! - days.get(b)!;
  groups.overdue.sort(byDays);
  groups.upcoming.sort(byDays);
  groups.paid.sort((a, b) => (b.lastPaidDate?.getTime() ?? 0) - (a.lastPaidDate?.getTime() ?? 0));

  return groups;
}

/**
 * The late bills, most late first, and what they come to: one function behind both the count and the list it opens. Bills
 * switched off are not owed. Each counts everything overdue on it (`billOverdue`): water four periods behind is €240, a gym
 * with one part late is €120, not the €360 of its year.
 */
export function overdueBills(bills: BillWithStatus[], now: Date = new Date()): { bills: BillWithStatus[]; total: number } {
  const late = groupBills(
    bills.filter((bill) => bill.isActive),
    now,
  ).overdue;
  return { bills: late, total: round2(late.reduce((sum, bill) => sum + billOverdue(bill, now).total, 0)) };
}
