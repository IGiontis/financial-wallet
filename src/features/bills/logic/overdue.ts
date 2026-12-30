import { startOfMonth } from "date-fns";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { firestoreToDate, startOfDay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { isStoppedNow, isPausedOn } from "./pauses";
import { expectedAmount, unpaidParts } from "./payments";
import { getPeriodDueDate, getPeriodStart, getDeadline, billBorn, periodRan, getPeriodKey, shiftPeriodStart } from "./periods";
import { installmentAmount, installmentDueDates } from "./instalments";
import type { MonthForecastItem } from "./forecast";

/**
 * Off or not begun (`isStoppedNow`) AND owing nothing: only these leave «Ακόμα να πληρωθούν» for «Σταματημένα» / «Ξεκινούν
 * αργότερα». "Stopped now" is not enough: a quarterly bill paused for November whose period falls due on 10 December still
 * owes the full amount.
 */
export function restingNow(bill: BillWithStatus, now: Date = new Date()): boolean {
  return isStoppedNow(bill, now) && billOverdue(bill, now).count === 0 && (bill.isPaidThisPeriod || bill.outstandingAmount === 0);
}

/**
 * What the bill needs by its next deadline: the period's amount, or for a bill paid in parts the next part (€120 of the
 * gym's €360) plus any earlier part past its own deadline. Never more than the period still owes. Settled, or switched off
 * for now, the next payment is a later period's first part.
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

/**
 * The "still to pay" heading: what is left on the current period of each unpaid bill; one switched off for now counts
 * nothing. Earlier periods are the late total's (`overdueBills`), and a current period that is itself late is in both, so
 * the two are read side by side, never added together.
 */
export function outstandingTotal(bills: BillWithStatus[]): number {
  return round2(bills.filter((bill) => bill.isActive && !bill.isPaidThisPeriod).reduce((sum, bill) => sum + bill.outstandingAmount, 0));
}

// The app's one meaning of "overdue" (Ληξιπρόθεσμα): everything whose deadline has gone with no payment against it, this
// period's and every earlier one's alike. The tile, the card, the overview, the badge and the breakdown all read it through
// `billOverdue` below.

/**
 * How far back to look for unpaid periods: a year of monthly bills. The payment form reaches exactly as far, since a period
 * the late figure counts has to be one a payment can be filed against.
 */
export const MAX_ARREARS_LOOKBACK = 12;

/**
 * Every unpaid period, or unpaid part, that has come round by today. `owedFrom` "deadline": the deadline has gone
 * (overdue); "due" adds what is due today or in its grace window, on the same walk, so nothing is counted twice. Bounded by
 * the bill's own start (`periodRan`) as well as the lookback, or it would invent periods that never existed.
 */
function unpaidItems(bills: BillWithStatus[], now: Date, maxPeriodsBack: number, owedFrom: "deadline" | "due"): MonthForecastItem[] {
  const today = startOfDay(now);
  const items: MonthForecastItem[] = [];

  for (const bill of bills) {
    if (!bill.isActive) continue;
    // Without a due day nothing can be late: walked anyway, an undated bill would turn overdue on the 1st of every month.
    if (getPeriodDueDate(bill, now) === undefined) continue;

    const total = expectedAmount(bill);
    const born = billBorn(bill);
    const added = startOfMonth(firestoreToDate(bill.createdAt ?? bill.anchorDate));

    let start = getPeriodStart(bill, now);
    for (let i = 0; i <= maxPeriodsBack && periodRan(bill, start, born); i++) {
      const periodKey = getPeriodKey(bill, start);
      const due = getPeriodDueDate(bill, start) ?? start;

      // A paused month was never owed, so it cannot be in arrears — and a
      // paused period takes every one of its instalments with it.
      if (!isPausedOn(bill, due)) {
        // Instalment by instalment: one part paid does not settle the period.
        const unpaid = unpaidParts(bill, bill.payments, periodKey, total);

        installmentDueDates(bill, due).forEach((date, index) => {
          const amount = unpaid.get(index) ?? 0;
          const deadline = getDeadline(bill, date) ?? date;
          // Of a period from before the bill, only the parts since the month it was added: the rest were simply not recorded.
          if (start < born && date < added) return;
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
 * Unpaid periods (or parts, each on its own date) whose deadline has passed, oldest first, the current period's included.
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
 * Everything overdue on one bill, the definition every screen reads; a bill paid for this period can still be overdue. When
 * the walk finds nothing but the status's own deadline has gone (no due day or payments behind it, or switched off), the
 * one payment it names is late; the totals leave switched-off bills out themselves.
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
 * What a bill asks of you today: everything overdue, plus a payment due today or inside its grace window. Water three
 * periods behind on the 5th, October due on the 10th, owes €180; past the 10th October is in the overdue €240 itself, so it
 * is never added twice.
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
