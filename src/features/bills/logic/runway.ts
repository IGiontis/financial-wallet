import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { startOfDay, toISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { billOverdue, amountDueNext } from "./overdue";
import { isHardDeadline } from "./periods";

// "How much do I need to have, and by when?" Each checkpoint is a real deadline date carrying a running total.

export interface CashCheckpoint {
  /** Last day the money has to be in place. */
  date: Date;
  bills: BillWithStatus[];
  /** Falling due on this date alone. */
  amount: number;
  /** Everything from today through this date. */
  cumulative: number;
  /** How many bills that running total covers. */
  cumulativeCount: number;
  /** How many of the cumulative set cannot be paid a day late. */
  strictCount: number;
  /** True when this checkpoint carries bills whose deadline has already gone. */
  overdue: boolean;
  /** What each bill brings to it — the rows its sheet lists, adding up to `amount`. */
  items: { bill: BillWithStatus; amount: number; overdue: boolean }[];
}

export function cashRunway(bills: BillWithStatus[], now: Date = new Date(), limit = 3): CashCheckpoint[] {
  const today = startOfDay(now);

  const byDate = new Map<string, CashCheckpoint>();
  const add = (date: Date, bill: BillWithStatus, amount: number, overdue: boolean) => {
    const entry = byDate.get(toISODay(date)) ?? { date, bills: [], amount: 0, cumulative: 0, cumulativeCount: 0, strictCount: 0, overdue: false, items: [] };
    if (!entry.bills.includes(bill)) entry.bills.push(bill);
    entry.items.push({ bill, amount, overdue });
    entry.amount = round2(entry.amount + amount);
    if (overdue) entry.overdue = true;
    byDate.set(toISODay(date), entry);
  };

  for (const bill of bills) {
    if (!bill.isActive) continue;

    // Everything overdue, earlier periods included, is needed now, so it lands on today's checkpoint. The late tile's figure.
    const overdue = billOverdue(bill, now);
    if (overdue.count > 0) add(today, bill, overdue.total, true);

    // Then this period's next payment, on its own deadline: one instalment, not the whole period. Only while that deadline is
    // ahead; once gone it is among the overdue above, and adding it here would ask for it twice.
    const deadline = bill.deadline;
    if (!bill.isPaidThisPeriod && deadline && deadline >= today) {
      add(startOfDay(deadline), bill, amountDueNext(bill, now), false);
    }
  }

  const checkpoints = Array.from(byDate.values()).sort((a, b) => a.date.getTime() - b.date.getTime());

  // Counted as bills, not entries: water owing July now and October on the
  // 10th is one bill to deal with, not two.
  let running = 0;
  const counted = new Set<BillWithStatus>();
  for (const checkpoint of checkpoints) {
    running = round2(running + checkpoint.amount);
    checkpoint.bills.forEach((bill) => counted.add(bill));
    checkpoint.cumulative = running;
    checkpoint.cumulativeCount = counted.size;
    checkpoint.strictCount = [...counted].filter(isHardDeadline).length;
  }

  return checkpoints.slice(0, limit);
}
