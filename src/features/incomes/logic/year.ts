import { addMonths, endOfMonth, startOfMonth } from "date-fns";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { round2 } from "../../../shared/utils/rounding";
import { type Income, isActiveIncome } from "./shape";
import { expectedAmount } from "./amounts";
import { occurrencesForMonths } from "./occurrences";

export interface IncomeYearRow {
  income: Income;
  /** What one time brings — the variable's mean once it has one. */
  each: number;
  count: number;
  total: number;
  approximate: boolean;
}

export interface IncomeYear {
  from: Date;
  to: Date;
  total: number;
  /** total / 12: what a month brings across the year, pauses included. */
  perMonth: number;
  rows: IncomeYearRow[];
  approximate: boolean;
}

/**
 * The twelve months from this one: what each income brings, counted in real occurrences. A pause costs exactly the months
 * it covers, and a weekly income brings its 52 or 53, not "4 a month".
 */
export function incomeYear(incomes: Income[], transactions: Transaction[], now: Date, months = 12): IncomeYear {
  const from = startOfMonth(now);
  const to = endOfMonth(addMonths(from, months - 1));
  const rows = incomes
    .filter(isActiveIncome)
    .map((income) => {
      const expected = expectedAmount(income, transactions);
      const count = occurrencesForMonths(income, from, to).length;
      return { income, each: expected.amount, count, total: round2(expected.amount * count), approximate: !!income.variable };
    })
    .sort((a, b) => b.total - a.total);
  const total = round2(rows.reduce((sum, r) => sum + r.total, 0));
  return { from, to, total, perMonth: round2(total / months), rows, approximate: rows.some((r) => r.approximate && r.count > 0) };
}

export interface IncomeMonthAhead {
  /** First day of the month. */
  start: Date;
  /** What every active income is expected to bring in it. */
  total: number;
  /** How many arrivals make that up. */
  count: number;
  /** Some of it is a variable income's estimate. */
  approximate: boolean;
}

/** One time an income is expected in a month, at the figure the plans use. */
export interface IncomeMonthItem {
  income: Income;
  date: Date;
  /** No day yet: somewhere in the month. */
  undated: boolean;
  amount: number;
  /** A variable income's estimate. */
  approximate: boolean;
}

/** Every time an active income is expected in `month`, soonest first — what a month's bar is made of. */
export function incomeMonthItems(incomes: Income[], transactions: Transaction[], month: Date): IncomeMonthItem[] {
  const start = startOfMonth(month);
  return incomes
    .filter(isActiveIncome)
    .flatMap((income) => {
      const each = expectedAmount(income, transactions).amount;
      return occurrencesForMonths(income, start, start).map((o) => ({ income, date: o.date, undated: !!o.undated, amount: each, approximate: !!income.variable }));
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime() || b.amount - a.amount);
}

/**
 * The same twelve months as `incomeYear`, one by one and counted the same way, so the twelve add up to the year's total to
 * the cent. Each is the sum of its `incomeMonthItems`, the list its bar opens.
 */
export function incomeMonthsAhead(incomes: Income[], transactions: Transaction[], now: Date, months = 12): IncomeMonthAhead[] {
  return Array.from({ length: months }, (_, i) => {
    const start = addMonths(startOfMonth(now), i);
    const items = incomeMonthItems(incomes, transactions, start);
    return { start, total: round2(items.reduce((sum, item) => sum + item.amount, 0)), count: items.length, approximate: items.some((item) => item.approximate) };
  });
}
