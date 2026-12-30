import { startOfMonth, subMonths } from "date-fns";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { endOfDay, firestoreToDate, toISOMonth } from "../../../shared/utils/dates";
import { BUSINESS_CATEGORY_ID } from "../../../shared/utils/categories";
import { detectSalary, type SalaryPattern } from "../detectSalary";
import { isPlainIncome } from "../../../shared/utils/moneyModel";
import { closeTo } from "./arrived";

export interface SalarySuggestion {
  pattern: SalaryPattern;
  /** What «Όχι» remembers: "1450@30". */
  signature: string;
  /** The first month it was seen, "YYYY-MM" — where the history should start. */
  since: string;
}

export const salarySignature = (pattern: Pick<SalaryPattern, "amount" | "dayOfMonth">) => `${pattern.amount}@${pattern.dayOfMonth}`;

/**
 * The salary the records suggest: `detectSalary` over the records that may be one: not what «Ήρθε» wrote, which
 * belongs to an income that exists, nor a business's profits. Nothing is saved until the user says yes; a «Όχι» is remembered
 * for that amount and day.
 */
export function salarySuggestion(transactions: Transaction[], now: Date, declined: readonly string[] = []): SalarySuggestion | undefined {
  const untagged = transactions.filter((tx) => !tx.incomeId && tx.categoryId !== BUSINESS_CATEGORY_ID);
  const pattern = detectSalary(untagged, now);
  if (!pattern) return undefined;
  const signature = salarySignature(pattern);
  if (declined.includes(signature)) return undefined;

  const earliest = startOfMonth(subMonths(now, 4));
  // To the end of today, as `detectSalary` counts.
  const latest = endOfDay(now);
  let since: Date | undefined;
  for (const tx of untagged) {
    if (!isPlainIncome(tx)) continue;
    const date = firestoreToDate(tx.date);
    if (date < earliest || date > latest || !closeTo(Math.abs(tx.amount), pattern.amount)) continue;
    if (!since || date < since) since = date;
  }
  return { pattern, signature, since: toISOMonth(since ?? now) };
}
