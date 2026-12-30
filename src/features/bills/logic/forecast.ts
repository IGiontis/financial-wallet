import type { Bill, BillWithStatus } from "../../../shared/types/IndexTypes";
import { firestoreToDate } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { expectedAmount, unpaidParts, paidSum } from "./payments";
import { billBorn, shiftPeriodStart, getPeriodStart, getPeriodDueDate, getPeriodKey, periodRan, getIntervalCount } from "./periods";
import { isPausedOn } from "./pauses";
import { paymentsByInstallment, installmentDueDates } from "./instalments";

export interface PeriodTotals {
  due: number; // still to pay
  paid: number; // already covered
  total: number; // due + paid
  paidPct: number; // 0–100
  unpaidCount: number;
  totalCount: number;
}

// Fixed apart from variable, because the two carry different confidence. Real occurrences, not a monthly average: a
// quarterly bill landing in September belongs in September's figure in full.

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
  /** Which instalment of the period this is, 0-based: what a payment for it is filed under. 0 for a bill paid in one go. */
  installmentIndex?: number;
  /**
   * When the money actually left, for something already settled. Not `date`: September's rent paid on 29 August is filed
   * under September, the month that owes it, but was not paid on 1 September.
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
 * Every payment landing in the calendar month `monthOffset` months from now, with what is already settled kept apart: pay
 * September's rent in August and what September still asks drops accordingly.
 */
export function monthForecast(bills: BillWithStatus[], now: Date = new Date(), monthOffset = 1): MonthForecast {
  const monthStart = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0, 23, 59, 59, 999);

  const items: MonthForecastItem[] = [];

  for (const bill of bills) {
    if (!bill.isActive) continue;
    const total = expectedAmount(bill);
    const born = billBorn(bill);

    // Anchored on the month asked about, not on today: a bucket that opened last month can still fall due inside this one. One
    // bucket further back, because instalments can run past the end of their own period (due in November, paid in three: the
    // last part is in January).
    let start = shiftPeriodStart(bill, getPeriodStart(bill, monthStart), -1);
    for (let i = 0; i < MAX_PERIODS_PER_MONTH && start <= monthEnd; i++) {
      // A bill with no due day still lands somewhere — treat the period's own
      // start as the date it arrives, rather than dropping it from the total.
      const due = getPeriodDueDate(bill, start) ?? start;
      const periodKey = getPeriodKey(bill, start);
      // Asked of the period, not of each part: a paused period takes all of its
      // instalments with it, as it does in the planner.
      const paused = isPausedOn(bill, due);
      // Keyed by instalment and summed, not one payment per period: October's part does not stand for the whole year.
      const paidParts = paymentsByInstallment(bill, bill.payments, periodKey);
      const unpaid = unpaidParts(bill, bill.payments, periodKey, total);

      // The look-back is for a period that really ran. One from before the bill
      // existed was never owed — unless something was paid for it, which is a fact.
      const beforeBill = i === 0 && !periodRan(bill, start, born);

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

export interface CategoryCost {
  categoryId: string;
  label: string;
  yearlyAmount: number;
  percentage: number;
}

/** Projected annual cost by category, from each bill's monthly equivalent, so different intervals are comparable. */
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

/** The summary-card figures, read off the same breakdown the card opens onto, so the two cannot disagree. */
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

/**
 * Whether a set of bills adds up to a figure that can be relied on. A variable bill carries an estimate, and a monthly
 * figure covering anything not billed monthly is a spread average (a €360 yearly gym as €30 a month).
 */
export function totalsAreApproximate(bills: Pick<Bill, "amount" | "isVariableAmount" | "frequency" | "intervalCount">[]): { monthly: boolean; yearly: boolean } {
  const variable = bills.some((bill) => bill.isVariableAmount);
  const spread = bills.some((bill) => bill.frequency !== "monthly" || getIntervalCount(bill) !== 1);

  return { monthly: variable || spread, yearly: variable };
}

export interface SalaryShare {
  /** What is left of the pay once the bills are covered. Negative means they overrun it. */
  left: number;
  /** Share of the pay the bills take, 0–100. Can exceed 100 when they overrun it. */
  takenPct: number;
  /** Share left over, 0–100. Floors at zero rather than reporting a negative share. */
  leftPct: number;
}

/** What the monthly bills take out of the monthly pay, and what is left. Undefined without a salary. */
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

// Which months are the heavy ones, which an average spread over twelve hides. Built on `monthForecast`, one call per month,
// so a month here and the "next month" card are the same arithmetic.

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
