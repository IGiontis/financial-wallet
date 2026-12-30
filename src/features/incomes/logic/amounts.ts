import { startOfDay, startOfMonth } from "date-fns";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { firestoreToDate, toISODay } from "../../../shared/utils/dates";
import { isPlainIncome } from "../../../shared/utils/moneyModel";
import { round2 } from "../../../shared/utils/rounding";
import { type Income, isActiveIncome, everyOf } from "./shape";
import { occurrencesForMonths } from "./occurrences";

/** How many arrivals a variable income needs before its own record replaces the estimate. */
export const VARIABLE_MEAN_COUNT = 3;

/** Money in that is ordinary income — not savings coming back. Same test as the Planner's. */
// Borrowed money is never the salary arriving, however close the figure.

/** One «Ήρθε» per occurrence: two records for the same time (a rent paid in two parts) are one arrival. */
export interface IncomeArrival {
  due: string;
  date: Date;
  amount: number;
  transactions: Transaction[];
}

/** Everything recorded with «Ήρθε» for this income, newest first. */
export function incomeArrivals(income: Pick<Income, "id">, transactions: Transaction[]): IncomeArrival[] {
  const byDue = new Map<string, IncomeArrival>();
  for (const tx of transactions) {
    if (tx.incomeId !== income.id || !isPlainIncome(tx)) continue;
    const date = startOfDay(firestoreToDate(tx.date));
    const due = tx.incomeDue ?? toISODay(date);
    const known = byDue.get(due);
    if (known) {
      known.amount = round2(known.amount + Math.abs(tx.amount));
      if (date < known.date) known.date = date;
      known.transactions.push(tx);
    } else {
      byDue.set(due, { due, date, amount: round2(Math.abs(tx.amount)), transactions: [tx] });
    }
  }
  return [...byDue.values()].sort((a, b) => b.date.getTime() - a.date.getTime() || b.due.localeCompare(a.due));
}

export interface ExpectedAmount {
  /** What to plan with. */
  amount: number;
  /** Still the typed estimate: a variable income without three arrivals yet. */
  estimated: boolean;
  /** The arrivals behind the mean, newest first — and the "usually 300–340" range. */
  recent: number[];
}

/**
 * What one occurrence is expected to bring. A variable income brings its estimate until it has come three times, then the
 * mean of the last three, counted from «Ήρθε» records only: an unrelated payment in the same category must not move the
 * forecast.
 */
export function expectedAmount(income: Income, transactions: Transaction[]): ExpectedAmount {
  if (!income.variable) return { amount: income.amount, estimated: false, recent: [] };
  const recent = incomeArrivals(income, transactions)
    .slice(0, VARIABLE_MEAN_COUNT)
    .map((a) => a.amount);
  if (recent.length < VARIABLE_MEAN_COUNT) return { amount: income.amount, estimated: true, recent };
  return { amount: round2(recent.reduce((sum, n) => sum + n, 0) / recent.length), estimated: false, recent };
}

/** «Ο μισθός μου»: the one active income marked as the salary, if there is one. */
export function salaryIncome(incomes: Income[]): Income | undefined {
  return incomes.find((i) => i.isSalary && isActiveIncome(i));
}

/**
 * When an income comes in the month `date` falls in, and what it brings, the first time. Undefined when it does not come
 * that month, or has no day to put it on. A month's pay that a weekend brought into the month before is there from the 1st.
 */
export function incomeInMonth(income: Income, transactions: Transaction[], date: Date): { amount: number; dayOfMonth: number } | undefined {
  const first = occurrencesForMonths(income, date, date)[0];
  if (!first || first.undated) return undefined;
  return { amount: expectedAmount(income, transactions).amount, dayOfMonth: first.date < startOfMonth(date) ? 1 : first.date.getDate() };
}

/** Weeks in an average month: 52 a year over 12 months. */
const WEEKS_PER_MONTH = 52 / 12;

/**
 * What one income brings in an average month, at its own rate: every 2 months, half its figure; weekly, 52 ⁄ 12 of it;
 * yearly, a twelfth. Pauses are not spread into it: a month's rate, not a year's average.
 */
export function monthlyEquivalent(income: Income, transactions: Transaction[]): number {
  const each = expectedAmount(income, transactions).amount;
  const every = everyOf(income);
  switch (income.frequency) {
    case "weekly":
      return round2((each * WEEKS_PER_MONTH) / every);
    case "yearly":
      return round2(each / (12 * every));
    case "monthly":
      return round2(each / every);
  }
}
