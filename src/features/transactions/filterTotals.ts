import type { Transaction } from "../../shared/types/IndexTypes";
import { goalPaid, isEarning, isSpending } from "../../shared/utils/moneyModel";

// What the Transactions page counts as money in and money out — the one rule
// its filter totals, the phone's summary, the day headings and the calendar
// tab all add up by, so the month on the calendar and the same month on the
// list can never say two different things.
//
// The money model's (`isEarning`, `isSpending`): a deposit into a goal or an
// investment, money out of a goal, a transfer or a loan's cash is neither.

/** Which side of the totals a record counts on — `null` for one that only moved money. */
export type TotalsSide = "in" | "out" | null;

export function totalsSide(tx: Transaction): TotalsSide {
  if (isEarning(tx)) return "in";
  return isSpending(tx) ? "out" : null;
}

export interface FilterTotals {
  earned: number;
  spent: number;
  /** How much of `spent` goals paid. */
  fromGoals: number;
  /** `earned − spent + fromGoals`: what goals paid did not come out of this stretch. */
  net: number;
  count: number;
}

export function computeFilterTotals(transactions: Transaction[]): FilterTotals {
  let earned = 0;
  let spent = 0;
  let fromGoals = 0;

  for (const tx of transactions) {
    const side = totalsSide(tx);
    if (side === "in") earned += tx.amount;
    else if (side === "out") {
      spent += Math.abs(tx.amount);
      fromGoals += goalPaid(tx);
    }
  }

  return { earned, spent, fromGoals, net: earned - spent + fromGoals, count: transactions.length };
}
