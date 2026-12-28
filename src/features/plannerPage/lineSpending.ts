import { differenceInCalendarDays, endOfMonth, isSameMonth, startOfMonth } from "date-fns";
import { firestoreToDate, parseISODay } from "../../shared/utils/dates";
import { goalPaid } from "../../shared/utils/moneyModel";
import { categorySplit } from "../transactions/transactionInsights";
import type { Bill, Transaction } from "../../shared/types/IndexTypes";
import type { BudgetLine, PlannerEvent } from "./plannerUtils";
import { round2 } from "../../shared/utils/rounding";

// A budget line linked to the categories it covers is a limit as well as a rate: what is already spent has left the balance
// the plan starts from, so the rest of this month is charged only what is still kept of it (`keptOfLimit`).

/** What a record takes out of a limit; what a goal paid of it takes nothing. Undefined when nothing is left. */
function chargedToLimit(tx: Transaction): Transaction | undefined {
  const paid = goalPaid(tx);
  if (paid === 0) return tx;
  const amount = round2(Math.abs(tx.amount) - paid);
  return amount > 0.005 ? { ...tx, amount } : undefined;
}

/** What limits are charged, per category, between two dates — the sum and how many times. */
function spendingByCategory(transactions: Transaction[], from: Date, to: Date): Map<string, { amount: number; count: number }> {
  const inRange = transactions
    .filter((tx) => {
      const date = firestoreToDate(tx.date);
      return date >= from && date <= to;
    })
    .flatMap((tx) => chargedToLimit(tx) ?? []);

  // Through `categorySplit`, which already knows that a goal deposit is a transfer and not spending.
  return new Map(categorySplit(inRange, "expense", Number.MAX_SAFE_INTEGER).map((slice) => [slice.categoryId, { amount: round2(slice.amount), count: slice.count }]));
}

/** What limits are charged, per category, between two dates. */
export function spentByCategory(transactions: Transaction[], from: Date, to: Date): Map<string, number> {
  return new Map([...spendingByCategory(transactions, from, to)].map(([id, { amount }]) => [id, amount]));
}

/**
 * What each line with categories has spent in the month of `now`, a dated expense later in it included. A line with
 * none is not listed: 0 would read as "nothing spent".
 */
export function lineSpentThisMonth(lines: Pick<BudgetLine, "id" | "categoryIds">[], transactions: Transaction[], now: Date): Map<string, number> {
  const tracked = lines.filter((line) => (line.categoryIds?.length ?? 0) > 0);
  if (tracked.length === 0) return new Map();
  const spent = spentByCategory(transactions, startOfMonth(now), endOfMonth(now));
  return new Map(tracked.map((line) => [line.id, round2((line.categoryIds ?? []).reduce((sum, id) => sum + (spent.get(id) ?? 0), 0))]));
}

/** The days of today's month a limit is shared over: all of them, or from the day it was written when that is in this month. */
export function daysOfLimit(line: Pick<BudgetLine, "since">, today: Date): number {
  const written = parseISODay(line.since ?? "");
  const first = written && isSameMonth(written, today) && written <= today ? written : startOfMonth(today);
  return differenceInCalendarDays(endOfMonth(today), first) + 1;
}

/**
 * What a limit still keeps of the plan's money for the rest of the month: what is left of it, but never more than the share of
 * the days to come, so what is not spent is let go a little every day. Its bills are apart: theirs is not free to go.
 * `daysCounted` is the month's days, or for a limit written during it the days from that one on (`daysOfLimit`).
 */
export function keptOfLimit({ limit, spent, billsPaid, billsToPay, daysLeft, daysCounted }: { limit: number; spent: number; /** Of `spent`. */ billsPaid: number; billsToPay: number; /** Today among them. */ daysLeft: number; daysCounted: number }): number {
  const left = limit - spent - billsToPay;
  const share = ((limit - billsPaid - billsToPay) * daysLeft) / daysCounted;
  return round2(Math.max(Math.min(left, share), 0));
}

/** Which line has each category, so one category is never counted by two lines. */
export function categoryOwners(lines: Pick<BudgetLine, "id" | "label" | "categoryIds">[]): Map<string, { id: string; label: string }> {
  const owners = new Map<string, { id: string; label: string }>();
  for (const line of lines) for (const id of line.categoryIds ?? []) if (!owners.has(id)) owners.set(id, { id: line.id, label: line.label });
  return owners;
}

/** What the plan still has to pay, in one month, of bills in a line's categories: it comes out of the limit on the bill's day. */
export function billsStillInside(line: Pick<BudgetLine, "categoryIds">, events: PlannerEvent[], bills: Pick<Bill, "id" | "categoryId">[], month: Date): number {
  const covered = new Set(line.categoryIds ?? []);
  const inside = new Set(bills.filter((bill) => covered.has(bill.categoryId)).map((bill) => bill.id));
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  return round2(events.reduce((sum, e) => (e.billId && inside.has(e.billId) && e.date >= from && e.date <= to ? sum - e.amount : sum), 0));
}

/** What one line's categories took in one month: each on its own, biggest first, and their sum. */
export interface LineMonthSpend {
  total: number;
  /** `count`: how many times it was spent on — «Φαγητό (12)». */
  byCategory: { categoryId: string; amount: number; count: number }[];
}

/** One line's month by category, from the `spentByCategory` the limit is charged from. A category with nothing spent is listed at zero. */
export function lineMonthSpend(line: Pick<BudgetLine, "categoryIds">, transactions: Transaction[], month: Date): LineMonthSpend {
  const spent = spendingByCategory(transactions, startOfMonth(month), endOfMonth(month));
  const byCategory = (line.categoryIds ?? [])
    .map((categoryId) => ({ categoryId, amount: spent.get(categoryId)?.amount ?? 0, count: spent.get(categoryId)?.count ?? 0 }))
    .sort((a, b) => b.amount - a.amount);
  return { total: round2(byCategory.reduce((sum, row) => sum + row.amount, 0)), byCategory };
}

/**
 * The records behind each of a line's categories in one month, newest first. Each record is asked of `categorySplit`
 * on its own (a goal deposit is a transfer, and left out), so the rows add up to the figure beside them.
 */
export function lineMonthRecords(line: Pick<BudgetLine, "categoryIds">, transactions: Transaction[], month: Date): Map<string, Transaction[]> {
  const covered = new Set(line.categoryIds ?? []);
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  const records = new Map<string, Transaction[]>();
  for (const record of transactions) {
    if (!covered.has(record.categoryId)) continue;
    const date = firestoreToDate(record.date);
    if (date < from || date > to) continue;
    const tx = chargedToLimit(record);
    if (!tx) continue;
    const slice = categorySplit([tx], "expense", 1)[0];
    if (slice?.categoryId !== tx.categoryId) continue;
    records.set(tx.categoryId, [...(records.get(tx.categoryId) ?? []), tx]);
  }
  for (const list of records.values()) list.sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());
  return records;
}
