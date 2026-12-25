import { firestoreToDate, startOfDay, endOfDay, daysBetween, toISODay } from "../../shared/utils/dates";
import { goalPaid, isEarning, isSpending, isTransfer } from "../../shared/utils/moneyModel";
import type { Transaction } from "../../shared/types/IndexTypes";
import { oneRowPerMove } from "./transfers";
import { matchesQuery, searchQuery, type SearchQuery } from "../../shared/utils/search";

// «Βιβλίο κινήσεων»: every record of a stretch, dense and read-only, by day,
// with what came in and went out and where that leaves the stretch so far.
//
// What counts as in and out is the money model's (`isEarning`, `isSpending`),
// so the totals here are the totals everywhere. Money that only changed
// pockets — a transfer, a loan's money, money into or out of a goal — is listed,
// signed by the way it moved, and counted in neither.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The three kinds of record: money in, money out, and money that only changed pockets. */
export type LedgerSide = "in" | "out" | "moves";

export const LEDGER_SIDES: readonly LedgerSide[] = ["in", "out", "moves"];

export interface LedgerRow {
  tx: Transaction;
  date: Date;
  /** When it was written down — the order within a day, and the time shown. */
  recordedAt?: Date;
  /** +1 money in, −1 money out, by the way it moved. */
  sign: 1 | -1;
  amount: number;
  /** Counted in the stretch's in and out; a move between pockets is not. */
  counted: boolean;
  /** The stretch's net up to and including this record; what a goal paid of it takes nothing off. */
  running: number;
}

export interface LedgerDay {
  key: string;
  date: Date;
  /** Newest first, as the transactions list has them. */
  rows: LedgerRow[];
  in: number;
  out: number;
}

export interface LedgerCategory {
  categoryId: string;
  amount: number;
  count: number;
  /** Of the side's total, 0–1. */
  share: number;
  /** The records behind it, newest first — what a tap on the category lists. */
  rows: LedgerRow[];
}

export interface Ledger {
  days: LedgerDay[];
  in: number;
  out: number;
  /** How much of `out` goals paid. */
  fromGoals: number;
  /** `in − out + fromGoals`. */
  net: number;
  count: number;
  /** Spending per day over the days of the stretch that have begun. */
  perDay: number;
  spending: LedgerCategory[];
  earning: LedgerCategory[];
}

export interface LedgerOptions {
  from: Date;
  /** Inclusive, to the end of its day. */
  to: Date;
  now?: Date;
  /**
   * Which kinds of record to keep — any of them; absent, or all three, is
   * everything. A record is kept when it is of a kind that is on, so the
   * totals are those of what is listed: with the moves and the income on, out
   * is nothing.
   */
  kinds?: readonly LedgerSide[];
  /** The account a record belongs to (see `accountOf`); with `account`, only that one's. */
  accountOf?: (tx: Transaction) => string | undefined;
  account?: string;
  /**
   * Only the records of these categories — several ids when one name is both
   * an income and an expense category, which the reader picks as one.
   */
  categories?: readonly string[];
  query?: string;
  /**
   * Whether a record is found by `query` — the shared search (`matchesSearch`:
   * its category's name, a business's name, «Κέρδος»…). Absent, the
   * description alone, as typed.
   */
  matches?: (tx: Transaction, query: SearchQuery) => boolean;
}

function signOf(tx: Transaction): 1 | -1 {
  if (isTransfer(tx)) return tx.contributionType === "withdrawal" ? 1 : -1;
  return tx.type === "income" ? 1 : -1;
}

function categories(rows: LedgerRow[], pick: (row: LedgerRow) => boolean): LedgerCategory[] {
  const by = new Map<string, { amount: number; rows: LedgerRow[] }>();
  for (const row of rows) {
    if (!pick(row)) continue;
    const entry = by.get(row.tx.categoryId) ?? { amount: 0, rows: [] };
    entry.amount += row.amount;
    entry.rows.push(row);
    by.set(row.tx.categoryId, entry);
  }
  const total = [...by.values()].reduce((sum, e) => sum + e.amount, 0);
  return [...by.entries()]
    // `rows` arrive oldest first, as the running net is counted.
    .map(([categoryId, e]) => ({ categoryId, amount: round2(e.amount), count: e.rows.length, share: total > 0 ? e.amount / total : 0, rows: e.rows.reverse() }))
    .sort((a, b) => b.amount - a.amount);
}

export function buildLedger(transactions: Transaction[], options: LedgerOptions): Ledger {
  const { from, to, now = new Date(), kinds, account, categories: only, query = "" } = options;
  // Undefined when every kind is on: then nothing is asked of a record's kind at all.
  const on = kinds && !LEDGER_SIDES.every((s) => kinds.includes(s)) ? new Set(kinds) : undefined;
  const start = startOfDay(from);
  const end = endOfDay(to);
  const search = searchQuery(query);

  // Of a transfer, one card has its own half.
  const listed = account === undefined ? transactions : transactions.filter((tx) => !tx.transferPart || options.accountOf?.(tx) === account);

  const rows: LedgerRow[] = [];
  for (const tx of oneRowPerMove(listed)) {
    const date = firestoreToDate(tx.date);
    if (date < start || date > end) continue;
    if (account !== undefined && options.accountOf?.(tx) !== account) continue;
    if (only !== undefined && !only.includes(tx.categoryId)) continue;
    if (!search.blank && !(options.matches ? options.matches(tx, search) : matchesQuery(tx.description, search))) continue;
    const counted = isEarning(tx) || isSpending(tx);
    const sign = signOf(tx);
    if (on && !((on.has("in") && counted && sign > 0) || (on.has("out") && counted && sign < 0) || (on.has("moves") && !counted))) continue;
    const created = tx.createdAt ? firestoreToDate(tx.createdAt) : undefined;
    rows.push({ tx, date, recordedAt: created && !Number.isNaN(created.getTime()) ? created : undefined, sign, amount: round2(Math.abs(tx.amount)), counted, running: 0 });
  }

  // Oldest first for the running net, by day and then by when each was written.
  rows.sort((a, b) => daysBetween(b.date, a.date) || (a.recordedAt?.getTime() ?? 0) - (b.recordedAt?.getTime() ?? 0));
  let running = 0;
  for (const row of rows) {
    if (row.counted) running += row.sign * row.amount + goalPaid(row.tx);
    row.running = round2(running);
  }

  const byDay = new Map<string, LedgerDay>();
  for (const row of rows) {
    const key = toISODay(row.date);
    const entry = byDay.get(key) ?? { key, date: startOfDay(row.date), rows: [], in: 0, out: 0 };
    entry.rows.push(row);
    if (row.counted) {
      if (row.sign > 0) entry.in += row.amount;
      else entry.out += row.amount;
    }
    byDay.set(key, entry);
  }
  const days = [...byDay.values()]
    .map((d) => ({ ...d, rows: [...d.rows].reverse(), in: round2(d.in), out: round2(d.out) }))
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  const totalIn = round2(days.reduce((sum, d) => sum + d.in, 0));
  const totalOut = round2(days.reduce((sum, d) => sum + d.out, 0));
  const fromGoals = round2(rows.reduce((sum, r) => sum + goalPaid(r.tx), 0));
  // The days of the stretch that have begun: a month half gone is divided by its half.
  const lastDay = end < now ? end : now;
  const daysRun = Math.max(1, daysBetween(start, lastDay) + 1);

  return {
    days,
    in: totalIn,
    out: totalOut,
    fromGoals,
    net: round2(totalIn - totalOut + fromGoals),
    count: rows.length,
    perDay: round2(totalOut / daysRun),
    spending: categories(rows, (r) => r.counted && r.sign < 0),
    earning: categories(rows, (r) => r.counted && r.sign > 0),
  };
}

export interface LedgerCourse {
  /** The side's total so far, one value per day (a month) or per month (a year) that has begun. */
  values: number[];
  /** How many days or months the whole stretch has, so a half-gone month draws half a line. */
  slots: number;
}

/** How a side's total built up over the stretch — the last value is the side's total. */
export function ledgerCourse(days: readonly LedgerDay[], options: { from: Date; to: Date; now?: Date; by: "day" | "month"; side: "in" | "out" }): LedgerCourse {
  const { from, to, now = new Date(), by, side } = options;
  const slotOf = (date: Date) => (by === "month" ? (date.getFullYear() - from.getFullYear()) * 12 + date.getMonth() - from.getMonth() : daysBetween(startOfDay(from), startOfDay(date)));
  const slots = slotOf(to) + 1;
  const begun = Math.min(slots, Math.max(1, slotOf(now < to ? now : to) + 1));
  const per = new Array<number>(begun).fill(0);
  for (const day of days) {
    const slot = slotOf(day.date);
    if (slot >= 0 && slot < begun) per[slot] += day[side];
  }
  let sum = 0;
  return { values: per.map((v) => round2((sum += v))), slots };
}
