import type { Bill, BillWithStatus } from "../../shared/types/IndexTypes";
import { billOverdue, getIntervalCount, getPeriodOptions, MAX_ARREARS_LOOKBACK, type PeriodOption } from "./billsUtils";

// Which periods one payment can settle, and the ready lengths offered for them (`[bill:prepay]`).

/** Years ahead of this one a monthly bill can be paid for: up to that December. */
const MONTHLY_YEARS_AHEAD = 4;
/** Years a yearly bill offers from the current one on, and before it: whole rows of three. */
const YEARS_AHEAD = 9;
const YEARS_BACK = 3;

/** Lengths offered ready, in the bill's own unit. */
const LENGTHS = { monthly: [1, 3, 6, 12, 24], yearly: [1, 2, 3, 5], weekly: [1, 4, 12, 26, 52] } as const;

/** A period as the boxes show it; `isLate`: overdue, by the late list's own reckoning. */
export type PayPeriod = PeriodOption & { isLate: boolean };

/** Every period one payment can be filed under: at least as far back as the late figure looks, and some years ahead. */
export function payablePeriods(bill: BillWithStatus, now: Date = new Date()): PayPeriod[] {
  const late = new Set(billOverdue(bill, now).items.map((item) => item.periodKey));
  return offered(bill, now, late).map((p) => ({ ...p, isLate: late.has(p.key) }));
}

function offered(bill: BillWithStatus, now: Date, late: ReadonlySet<string>): PeriodOption[] {
  const every = getIntervalCount(bill);
  const month = now.getMonth();
  if (bill.frequency === "monthly") {
    // Back to a January, so the years on show are whole; a year back holds `MAX_ARREARS_LOOKBACK` months.
    const back = Math.max(MAX_ARREARS_LOOKBACK, Math.ceil((month + 12) / every));
    const last = now.getFullYear() + MONTHLY_YEARS_AHEAD;
    return getPeriodOptions(bill, bill.payments, now, Math.ceil((MONTHLY_YEARS_AHEAD * 12 + 12 - month) / every) + 1, back).filter((p) => p.start.getFullYear() <= last);
  }
  if (bill.frequency === "yearly") {
    const owedBack = -Math.min(0, ...getPeriodOptions(bill, bill.payments, now, 1, MAX_ARREARS_LOOKBACK).filter((p) => late.has(p.key)).map((p) => p.offset));
    return getPeriodOptions(bill, bill.payments, now, YEARS_AHEAD, Math.max(YEARS_BACK, Math.ceil(owedBack / YEARS_BACK) * YEARS_BACK));
  }
  const weeksLeft = 53 * 2 - Math.floor((month * 53) / 12);
  const last = now.getFullYear() + 1;
  return getPeriodOptions(bill, bill.payments, now, Math.ceil(weeksLeft / every), MAX_ARREARS_LOOKBACK).filter((p) => p.start.getFullYear() <= last);
}

/** The ready lengths that are whole periods of this bill: one every two months has no «3 μήνες». */
export function readyLengths(bill: Pick<Bill, "frequency" | "intervalCount">): number[] {
  const every = getIntervalCount(bill);
  const whole = LENGTHS[bill.frequency].filter((n) => n % every === 0);
  const own = bill.frequency === "yearly" && every > 1 ? [every, every * 2, every * 3] : [every];
  return [...new Set([...own, ...whole])].sort((a, b) => a - b);
}

/** Still to pay: what a ready length or «Όλο το 2027» takes along. An old unpaid month that is not owed is only ever chosen by hand. */
export const stillToPay = (p: PayPeriod) => !p.isPaid && !p.isPaused && (p.offset >= 0 || p.isLate);

/** What a ready length chooses: that long from `firstKey` on, less what is paid already or not charged inside it. */
export function readyRun(bill: Pick<Bill, "frequency" | "intervalCount">, options: PayPeriod[], firstKey: string, length: number): string[] {
  const from = options.findIndex((p) => p.key === firstKey);
  if (from < 0) return [];
  return options
    .slice(from, from + length / getIntervalCount(bill))
    .filter(stillToPay)
    .map((p) => p.key);
}

/** The first period still to pay once `paid` are settled. */
export const nextToPay = (options: PayPeriod[], paid: readonly string[]): PayPeriod | undefined => options.find((p) => stillToPay(p) && !paid.includes(p.key));
