import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { round2 } from "../../shared/utils/rounding";

/** One bill's year, for «Ο χρόνος»: what it costs over the next twelve months and its share of all of them. */
export interface YearCostRow {
  bill: BillWithStatus;
  /** Over the twelve months from this one, counting only the months it is charged in. */
  yearly: number;
  /** Of the whole year's bills, 0–100. */
  share: number;
  /** This row and every dearer one together, 0–100: «these three are 61%». */
  cumulative: number;
}

/**
 * Every running bill ranked by what it costs a year, with its share and the running share down the list. The year is
 * `monthlyEquivalent × 12`, so only the months it is charged in count, and the rows add up to the «Ετήσια προβολή» total.
 * Switched-off bills are not in it; one charged in none of the twelve months comes last, at zero.
 */
export function yearCostRanking(bills: BillWithStatus[]): { total: number; rows: YearCostRow[] } {
  const priced = bills
    .filter((b) => b.isActive)
    .map((bill) => ({ bill, yearly: round2(bill.monthlyEquivalent * 12) }))
    .sort((a, b) => b.yearly - a.yearly || a.bill.name.localeCompare(b.bill.name));
  const total = round2(priced.reduce((sum, row) => sum + row.yearly, 0));
  let running = 0;
  const rows = priced.map((row) => {
    running += row.yearly;
    return { ...row, share: total > 0 ? (row.yearly / total) * 100 : 0, cumulative: total > 0 ? (running / total) * 100 : 0 };
  });
  return { total, rows };
}
