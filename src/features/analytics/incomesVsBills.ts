import { addDays } from "date-fns";
import { monthForecast, periodTotals } from "../bills/billsUtils";
import { isActiveIncome, monthSummary, resolveIncomes, WEEKEND_DAYS, type Income } from "../incomes/incomesUtils";
import type { OccurrenceOverride } from "../plannerPage/plannerActuals";
import type { BillWithStatus, Transaction } from "../../shared/types/IndexTypes";
import { monthKey } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";

// A year of the Incomes page against the Bills page. No sums of its own: a month is `monthSummary` over
// `resolveIncomes` against `monthForecast`, so it cannot drift from what the two pages show. No read of its own.

/**
 * Which figure a month shows: `actual` is only what came in and was paid; `scheduled` is what is settled at what it
 * came to, the rest at what is expected. The one switch: the chart, legend, table and totals all read it.
 */
export function monthSource(monthStart: Date, now: Date): YearSource {
  return monthStart < new Date(now.getFullYear(), now.getMonth(), 1) ? "actual" : "scheduled";
}

export type YearSource = "actual" | "scheduled";

export interface IncomesBillsMonth {
  /** "2026-03" */
  key: string;
  start: Date;
  source: YearSource;
  income: number;
  bills: number;
  /** income − bills: what the month leaves after its bills, or (negative) how far short it falls. */
  difference: number;
}

export interface IncomesBillsYear {
  year: number;
  months: IncomesBillsMonth[];
  income: number;
  bills: number;
  difference: number;
}

export interface IncomesBillsInput {
  incomes: Income[];
  /** The words said per occurrence («δεν θα έρθει», another amount) — shared with the Planner. */
  overrides?: Record<string, OccurrenceOverride>;
  transactions: Transaction[];
  bills: BillWithStatus[];
  now: Date;
}

export function incomesVsBills(year: number, { incomes, overrides, transactions, bills, now }: IncomesBillsInput): IncomesBillsYear {
  // Switched off since, an income or a bill still counts in the months it ran; what is to come is only what is still on.
  const everyIncome = incomes.map((income) => ({ ...income, active: true }));
  // From a weekend before the year: January's pay may come on the last Friday of December.
  const statuses = resolveIncomes(everyIncome, { transactions, overrides, now }, addDays(new Date(year, 0, 1), -WEEKEND_DAYS), new Date(year, 11, 31, 23, 59, 59, 999));
  const activeIds = new Set(incomes.filter(isActiveIncome).map((i) => i.id));
  const scheduledStatuses = statuses.filter((s) => activeIds.has(s.incomeId));
  const everyBill = bills.map((bill) => ({ ...bill, isActive: true }));

  const months = Array.from({ length: 12 }, (_, m): IncomesBillsMonth => {
    const start = new Date(year, m, 1);
    const key = monthKey(start);
    const source = monthSource(start, now);
    const offset = (year - now.getFullYear()) * 12 + (m - now.getMonth());

    let income: number;
    let paidOut: number;
    if (source === "actual") {
      income = monthSummary(statuses, key).arrived;
      // Only what was paid; an unpaid time is not money that left.
      paidOut = periodTotals(monthForecast(everyBill, now, offset)).paid;
    } else {
      // What already came in or was paid stays, whatever was switched off since; only what is still to come asks whether it is on.
      const ahead = monthSummary(scheduledStatuses, key);
      income = monthSummary(statuses, key).arrived + ahead.missing + ahead.asking;
      paidOut = periodTotals(monthForecast(everyBill, now, offset)).paid + periodTotals(monthForecast(bills, now, offset)).due;
    }

    income = round2(income);
    const owed = round2(paidOut);
    return { key, start, source, income, bills: owed, difference: round2(income - owed) };
  });

  const income = round2(months.reduce((sum, m) => sum + m.income, 0));
  const billsTotal = round2(months.reduce((sum, m) => sum + m.bills, 0));
  return { year, months, income, bills: billsTotal, difference: round2(income - billsTotal) };
}

/** The years the picker offers: 2024 (or the first income's start, if earlier) to next year. */
export function incomesBillsYears(incomes: Income[], now: Date, first = 2024): number[] {
  let from = first;
  for (const income of incomes) {
    const year = Number(income.start?.slice(0, 4));
    if (Number.isFinite(year) && year > 1900 && year < from) from = year;
  }
  return Array.from({ length: now.getFullYear() + 1 - from + 1 }, (_, i) => from + i);
}
