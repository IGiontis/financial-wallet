import type { Transaction } from "../../shared/types/IndexTypes";
import { endOfDay, firestoreToDate } from "../../shared/utils/dates";

// ─── The categories you pick most (R46, owner 2026-12-08, design «Α») ─────────
//
// The category picker shows these first, over a line, and the rest A–Ω under
// it. Counted from the transactions the device already holds — no read.
//
// Only records written by hand count: those are the picks the picker is for.
// A bill paid from Πάγια, an income that came, a debt's money, a business
// closing, a goal's deposit and a transfer between your own accounts take
// their category from somewhere else, and a monthly bill would otherwise sit
// on top of the list for good.

/** The owner's numbers (2026-12-08): the last 3 months, used at least twice, at most 6. */
export const FREQUENT = { months: 3, min: 2, max: 6 } as const;

/** A record the reader chose the category of themselves. */
const pickedByHand = (tx: Transaction) =>
  !tx.transferId && !tx.refundId && !tx.billId && !tx.incomeId && !tx.debtId && !tx.debtPart && !tx.businessEntryId && !tx.goalId && !tx.isGoalTransaction && !tx.isInvestmentTransaction;

/**
 * The ids of the categories of `type` picked most in the last `months` months
 * up to `now`, most used first (a tie goes to the one used last), each used at
 * least `min` times, `max` of them at most.
 */
export function frequentCategoryIds(transactions: readonly Transaction[], type: "expense" | "income", now: Date, { months, min, max }: { months: number; min: number; max: number } = FREQUENT): string[] {
  const from = new Date(now.getFullYear(), now.getMonth() - months, now.getDate());
  // To the end of today: `now` may be the app's one reading of the day (`useToday`),
  // and a record written later today is still today's (R67).
  const latest = endOfDay(now).getTime();
  const counts = new Map<string, { count: number; last: number }>();
  for (const tx of transactions) {
    if (tx.type !== type || !tx.categoryId || !pickedByHand(tx)) continue;
    const at = firestoreToDate(tx.date).getTime();
    if (at < from.getTime() || at > latest) continue;
    const seen = counts.get(tx.categoryId) ?? { count: 0, last: 0 };
    counts.set(tx.categoryId, { count: seen.count + 1, last: Math.max(seen.last, at) });
  }
  return [...counts]
    .filter(([, c]) => c.count >= min)
    .sort(([, a], [, b]) => b.count - a.count || b.last - a.last)
    .slice(0, max)
    .map(([id]) => id);
}
