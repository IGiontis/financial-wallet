import { firestoreToDate } from "../../shared/utils/dates";
import { sumGoalPaid } from "../../shared/utils/moneyModel";
import { monthlyFlows, type MonthlyFlow } from "../analytics/analyticsUtils";
import { categorySplit } from "../transactions/transactionInsights";
import type { Transaction } from "../../shared/types/IndexTypes";
import { round2 } from "../../shared/utils/rounding";

/**
 * A period's figures, from the same functions the screens use (`categorySplit`, `monthlyFlows`), so paper and app cannot
 * disagree. Nothing is folded into an "other" bucket: on a statement that is a hole where a figure should be.
 */

export interface StatementLine {
  categoryId: string;
  label: string;
  icon: string;
  amount: number;
  /** Fraction of that side's total, 0–1. */
  share: number;
  count: number;
}

export interface StatementMonth {
  key: string;
  start: Date;
  income: number;
  expenses: number;
  fromGoals: number;
  net: number;
}

export interface Statement {
  from: Date;
  to: Date;
  income: number;
  expenses: number;
  /** How much of the expenses goals paid. */
  fromGoals: number;
  /** income − expenses + fromGoals. Negative means the period ran past what came in. */
  net: number;
  /** Rows counted, so a statement of nothing says so rather than showing zeros. */
  count: number;
  expenseLines: StatementLine[];
  incomeLines: StatementLine[];
  /** One row per month in the period. A single-month statement gets one. */
  months: StatementMonth[];
}

/** Names and icons come from the caller, which is where the translations live. */
export type CategoryNamer = (categoryId: string) => { label: string; icon: string };

/** Inclusive of both ends: a statement "for 2026" has to contain 31 December. */
export function withinPeriod(transactions: Transaction[], from: Date, to: Date): Transaction[] {
  return transactions.filter((tx) => {
    const date = firestoreToDate(tx.date);
    return date >= from && date <= to;
  });
}

const linesFrom = (transactions: Transaction[], mode: "expense" | "income", nameFor: CategoryNamer): StatementLine[] =>
  categorySplit(transactions, mode, Number.MAX_SAFE_INTEGER).map((slice) => ({
    categoryId: slice.categoryId,
    ...nameFor(slice.categoryId),
    amount: round2(slice.amount),
    share: slice.percentage / 100,
    count: slice.count,
  }));

export function buildStatement(transactions: Transaction[], from: Date, to: Date, nameFor: CategoryNamer): Statement {
  const scoped = withinPeriod(transactions, from, to);

  const expenseLines = linesFrom(scoped, "expense", nameFor);
  const incomeLines = linesFrom(scoped, "income", nameFor);

  // Summed from the lines rather than from a second pass over the rows, so the
  // total on the page is by construction the total of the rows above it.
  const expenses = round2(expenseLines.reduce((sum, line) => sum + line.amount, 0));
  const income = round2(incomeLines.reduce((sum, line) => sum + line.amount, 0));

  const fromGoals = sumGoalPaid(scoped);
  const months: StatementMonth[] = monthlyFlows(scoped, from, to).map((flow: MonthlyFlow) => ({
    key: flow.key,
    start: flow.start,
    income: round2(flow.income),
    expenses: round2(flow.expenses),
    fromGoals: flow.fromGoals,
    net: flow.net,
  }));

  return {
    from,
    to,
    income,
    expenses,
    fromGoals,
    net: round2(income - expenses + fromGoals),
    count: expenseLines.reduce((n, l) => n + l.count, 0) + incomeLines.reduce((n, l) => n + l.count, 0),
    expenseLines,
    incomeLines,
    months,
  };
}

// ─── Periods ────────────────────────────────────────────────────────────────

/** Whole year, both ends inclusive. */
export const yearRange = (year: number): { from: Date; to: Date } => ({
  from: new Date(year, 0, 1),
  to: new Date(year, 11, 31, 23, 59, 59, 999),
});

/** One month, `month` being 0-based as everywhere else in this codebase. */
export const monthRange = (year: number, month: number): { from: Date; to: Date } => ({
  from: new Date(year, month, 1),
  to: new Date(year, month + 1, 0, 23, 59, 59, 999),
});

/** Months `from`…`to` of one year, both 0-based and both inclusive. */
export const monthsRange = (year: number, from: number, to: number): { from: Date; to: Date } => ({
  from: new Date(year, Math.min(from, to), 1),
  to: new Date(year, Math.max(from, to) + 1, 0, 23, 59, 59, 999),
});

/** A period of the statement page: one year, and a run of its months (0-based, inclusive). */
export interface StatementPeriod {
  year: number;
  from: number;
  to: number;
}

const MONTH_PARAM = /^(\d{4})-(\d{2})$/;
const parseMonth = (value: string | null) => {
  const m = value ? MONTH_PARAM.exec(value) : null;
  if (!m) return undefined;
  const month = Number(m[2]) - 1;
  return month >= 0 && month <= 11 ? { year: Number(m[1]), month } : undefined;
};

/** The period an address asks for, months only (addresses carry no personal data). Both in one year, else undefined. */
export function periodFromParams(params: URLSearchParams): StatementPeriod | undefined {
  const from = parseMonth(params.get("from"));
  const to = parseMonth(params.get("to"));
  if (!from || !to || from.year !== to.year) return undefined;
  return { year: from.year, from: Math.min(from.month, to.month), to: Math.max(from.month, to.month) };
}

/** The same period written back into an address. */
export function periodParams({ year, from, to }: StatementPeriod): Record<string, string> {
  const month = (m: number) => `${year}-${String(m + 1).padStart(2, "0")}`;
  return { from: month(from), to: month(to) };
}

/** Years the user has records in, newest first. The current year is always there, so a new account has something to pick. */
export function yearsWithRecords(transactions: Transaction[], now: Date = new Date()): number[] {
  const years = new Set<number>([now.getFullYear()]);
  for (const tx of transactions) years.add(firestoreToDate(tx.date).getFullYear());
  return Array.from(years).sort((a, b) => b - a);
}
