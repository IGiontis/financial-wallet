import { startOfMonth, subMonths } from "date-fns";
import type { Transaction } from "../../shared/types/IndexTypes";
import { endOfDay, firestoreToDate } from "../../shared/utils/dates";
import { BUSINESS_CATEGORY_ID } from "../../shared/utils/categories";
import { isEarning } from "../../shared/utils/moneyModel";
import { round2 } from "../../shared/utils/rounding";

// The salary as the records suggest it, only ever a suggestion: the plan's money in comes only from the incomes typed on
// «Έσοδα». The Incomes page offers to add it; the Planner, with no incomes yet, says it found one.

export interface SalaryPattern {
  /** Median of the recent occurrences — resistant to one unusual month. */
  amount: number;
  /** Day of month it usually lands on. */
  dayOfMonth: number;
  /** How many separate months it was seen in. Two is the minimum to call it a pattern. */
  occurrences: number;
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

/**
 * Finds the recurring salary by taking the largest income in each recent month and checking it repeats: a salary is almost
 * always the biggest thing that arrives. A business's profits are never one. Undefined from a single month: one payment is not a
 * pattern.
 */
export function detectSalary(transactions: Transaction[], now: Date = new Date(), lookbackMonths = 4): SalaryPattern | undefined {
  const earliest = startOfMonth(subMonths(now, lookbackMonths));
  // To the end of today: `now` may be the app's one reading of the day (`useToday`), and a pay written later today is still
  // today's.
  const latest = endOfDay(now);

  const biggestPerMonth = new Map<string, { amount: number; day: number }>();
  for (const tx of transactions) {
    if (!isEarning(tx) || tx.categoryId === BUSINESS_CATEGORY_ID) continue;
    const date = firestoreToDate(tx.date);
    if (date < earliest || date > latest) continue;

    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const amount = Math.abs(tx.amount);
    const current = biggestPerMonth.get(key);
    if (!current || amount > current.amount) biggestPerMonth.set(key, { amount, day: date.getDate() });
  }

  const found = Array.from(biggestPerMonth.values());
  if (found.length < 2) return undefined;

  return {
    amount: round2(median(found.map((f) => f.amount))),
    dayOfMonth: Math.round(median(found.map((f) => f.day))),
    occurrences: found.length,
  };
}
