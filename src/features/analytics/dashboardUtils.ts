import { getDaysInMonth, startOfMonth, subMonths } from "date-fns";
import type { Transaction } from "../../shared/types/IndexTypes";
import { firestoreToDate } from "../../shared/utils/dates";
import { averageSavingsRate, savingsRate, type MonthlyFlow } from "./analyticsUtils";
import { round2 } from "../../shared/utils/rounding";

// The figures behind the dashboard at the top of the Analytics page, worked out from the same monthly flows as the charts below it.

const round1 = (n: number) => Math.round(n * 10) / 10;

// ─── The four totals ─────────────────────────────────────────────────────────

export interface PeriodTotals {
  income: number;
  expenses: number;
  /** How much of the expenses goals paid. */
  fromGoals: number;
  /** The sum of the months' own nets, so it matches the running "net position" to the cent (income − expenses rounded apart may not). */
  net: number;
  /** Share of income kept, weighted by income. Undefined with no income. */
  rate?: number;
}

export function periodTotals(flows: MonthlyFlow[]): PeriodTotals {
  return {
    income: round2(flows.reduce((sum, f) => sum + f.income, 0)),
    expenses: round2(flows.reduce((sum, f) => sum + f.expenses, 0)),
    fromGoals: round2(flows.reduce((sum, f) => sum + f.fromGoals, 0)),
    net: round2(flows.reduce((sum, f) => sum + f.net, 0)),
    rate: averageSavingsRate(flows),
  };
}

// ─── Last year ───────────────────────────────────────────────────────────────

/**
 * The same stretch a year earlier; in the month still running, only up to the same day, or a whole last October
 * against five days of this one would read as a fall. Undefined for "everything on record".
 */
export function lastYearWindow(from: Date | null, now: Date): { from: Date; to: Date } | undefined {
  if (!from) return undefined;
  const month = new Date(now.getFullYear() - 1, now.getMonth(), 1);
  const day = Math.min(now.getDate(), getDaysInMonth(month));
  return { from: subMonths(from, 12), to: new Date(month.getFullYear(), month.getMonth(), day) };
}

/** The first month anything was recorded in — before it, "nothing" means "not using the app yet". */
export function firstRecordMonth(transactions: Transaction[]): Date | undefined {
  let first: number | undefined;
  for (const tx of transactions) {
    const time = firestoreToDate(tx.date).getTime();
    if (!Number.isNaN(time) && (first === undefined || time < first)) first = time;
  }
  return first === undefined ? undefined : startOfMonth(new Date(first));
}

/** Only when the records reach back to last year's first month: otherwise every figure reads as a rise from nothing. */
export function hasLastYear(window: { from: Date } | undefined, firstMonth: Date | undefined): boolean {
  return !!window && !!firstMonth && firstMonth.getTime() <= startOfMonth(window.from).getTime();
}

/** Percentage change, one decimal. Undefined when there is nothing to change from. */
export function percentChange(current: number, previous: number): number | undefined {
  if (!(previous > 0)) return undefined;
  return round1(((current - previous) / previous) * 100);
}

// ─── Month by month, in full ─────────────────────────────────────────────────

export interface LedgerRow {
  key: string;
  start: Date;
  income: number;
  expenses: number;
  net: number;
  /** Share of the month's income kept. Undefined in a month with no income. */
  rate?: number;
  /** Running total of `net` — where the period stands at the month's end. */
  cumulative: number;
  /** The month still under way: its figures are not final. */
  running: boolean;
}

export interface MonthLedger {
  rows: LedgerRow[];
  /** Every month, the running one included — the same four figures as the tiles. */
  total: PeriodTotals;
  /** Per finished month. A month five days old would drag every average down. */
  average?: { income: number; expenses: number; net: number; months: number };
  /** Keys of the finished months that kept the most and the least. */
  best?: string;
  worst?: string;
  /** Finished months that kept something, of how many. */
  positive: { count: number; of: number };
}

/** Each month's figures and running position, the totals, and an average, best and worst over finished months only. */
export function monthLedger(flows: MonthlyFlow[], now: Date): MonthLedger {
  const runningStart = startOfMonth(now).getTime();
  let cumulative = 0;
  const rows: LedgerRow[] = flows.map((f) => {
    cumulative = round2(cumulative + f.net);
    return {
      key: f.key,
      start: f.start,
      income: f.income,
      expenses: f.expenses,
      net: f.net,
      rate: savingsRate(f.income, f.kept),
      cumulative,
      running: f.start.getTime() === runningStart,
    };
  });

  const finished = rows.filter((r) => !r.running);
  const sum = (field: "income" | "expenses" | "net") => finished.reduce((s, r) => s + r[field], 0);
  const average =
    finished.length > 0
      ? { income: round2(sum("income") / finished.length), expenses: round2(sum("expenses") / finished.length), net: round2(sum("net") / finished.length), months: finished.length }
      : undefined;

  // Two finished months at least, and a real difference between them: with
  // one month, or every month alike, "best" and "worst" would be the same.
  let best: LedgerRow | undefined;
  let worst: LedgerRow | undefined;
  for (const r of finished) {
    if (!best || r.net > best.net) best = r;
    if (!worst || r.net < worst.net) worst = r;
  }
  const ranked = finished.length >= 2 && best && worst && best.net !== worst.net;

  return {
    rows,
    total: periodTotals(flows),
    average,
    best: ranked ? best!.key : undefined,
    worst: ranked ? worst!.key : undefined,
    positive: { count: finished.filter((r) => r.net > 0).length, of: finished.length },
  };
}
